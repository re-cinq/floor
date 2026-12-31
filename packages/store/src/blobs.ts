// Content-addressed bytes behind every `file` item (docs/api_sketch.md, "Blobs"): a Postgres bytea store, sha256 the primary key.

import type { Pool, PoolClient } from "pg";
import { CappedBlobStorage, type BlobToSave } from "./blob-caps.js";

export { MAX_ARCHIVE_BYTES, MAX_BLOB_BYTES } from "./blob-caps.js";

export interface Blob {
  hash: string;
  bytes: Buffer;
  size: number;
  contentType: string | null;
  createdAt: Date;
}

export interface BlobsStoreDeps {
  connection: Pool | PoolClient;
}

/** Where content-addressed bytes live, whatever holds them. */
export interface BlobStorage {
  put(bytes: Buffer, contentType?: string): Promise<{ hash: string; size: number }>;
  putArchive(bytes: Buffer): Promise<{ hash: string; size: number }>;
  get(hash: string): Promise<Blob | null>;
  reapUnreferenced(storedBefore: Date): Promise<string[]>;
}

export class BlobsStore extends CappedBlobStorage implements BlobStorage {
  constructor(private readonly deps: BlobsStoreDeps) {
    super();
  }

  protected async save({ hash, bytes, size, contentType }: BlobToSave): Promise<void> {
    await this.deps.connection.query(`insert into blobs (hash, bytes, size, content_type) values ($1, $2, $3, $4) on conflict (hash) do nothing`, [hash, bytes, size, contentType]);
  }

  async get(hash: string): Promise<Blob | null> {
    const { rows } = await this.deps.connection.query(`select * from blobs where hash = $1`, [hash]);

    return rows[0] ? toBlob(rows[0]) : null;
  }

  /** Deletes every blob nothing names, stored before `storedBefore`. The age is what protects a visit still running: what it has uploaded is named by nothing until it reports, and it reports before its deadline. */
  async reapUnreferenced(storedBefore: Date): Promise<string[]> {
    const { rows } = await this.deps.connection.query(
      `with named as (
         select value ->> 'ref' as hash from assembly_runs, jsonb_each(start_items) as item(key, value)
         union
         select value #>> '{}' from station_runs, jsonb_each(coalesce(report -> 'produced', '{}'::jsonb)) as produced(key, value)
         union
         select session_ref from station_runs
         union
         select body ->> 'ref' from station_run_records where kind in ('produced', 'session')
         union
         select body ->> 'storedRef' from station_run_records where body ? 'storedRef'
         union
         select value from definitions, jsonb_each_text(coalesce(body -> 'files', '{}'::jsonb)) as file(key, value) where kind in ('line', 'repo_line')
       )
       delete from blobs
       where created_at < $1 and not exists (select 1 from named where named.hash = blobs.hash)
       returning hash`,
      [storedBefore],
    );

    return rows.map((row: { hash: string }) => row.hash);
  }
}

// snake_case mirrors Postgres's own column names verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
interface BlobRowRaw {
  hash: string;
  bytes: Buffer;
  size: string;
  content_type: string | null;
  created_at: Date;
}
/* eslint-enable @typescript-eslint/naming-convention */

function toBlob(row: BlobRowRaw): Blob {
  return { hash: row.hash, bytes: row.bytes, size: Number(row.size), contentType: row.content_type, createdAt: row.created_at };
}
