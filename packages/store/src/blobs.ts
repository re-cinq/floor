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
  now: () => Date;
}

/** Where content-addressed bytes live, whatever holds them. */
export interface BlobStorage {
  put(bytes: Buffer, contentType?: string): Promise<{ hash: string; size: number }>;
  putForVisit(visitId: string, bytes: Buffer, contentType?: string): Promise<{ hash: string; size: number }>;
  wasUploadedBy(visitId: string, hash: string): Promise<boolean>;
  putArchive(bytes: Buffer): Promise<{ hash: string; size: number }>;
  get(hash: string): Promise<Blob | null>;
  reapUnreferenced(storedBefore: Date): Promise<string[]>;
}

export class BlobsStore extends CappedBlobStorage implements BlobStorage {
  constructor(private readonly deps: BlobsStoreDeps) {
    super();
  }

  protected async save({ hash, bytes, size, contentType }: BlobToSave): Promise<void> {
    await this.deps.connection.query(`insert into blobs (hash, bytes, size, content_type, created_at) values ($1, $2, $3, $4, $5) on conflict (hash) do nothing`, [hash, bytes, size, contentType, this.deps.now()]);
  }

  protected async saveForVisit(visitId: string, { hash, bytes, size, contentType }: BlobToSave): Promise<void> {
    await this.deps.connection.query(
      `with stored as (insert into blobs (hash, bytes, size, content_type, created_at) values ($1, $2, $3, $4, $6) on conflict (hash) do nothing)
       insert into visit_uploads (station_run_id, hash) values ($5, $1) on conflict do nothing`,
      [hash, bytes, size, contentType, visitId, this.deps.now()],
    );
  }

  async wasUploadedBy(visitId: string, hash: string): Promise<boolean> {
    const { rows } = await this.deps.connection.query(`select 1 from visit_uploads where station_run_id = $1 and hash = $2`, [visitId, hash]);

    return rows.length > 0;
  }

  async get(hash: string): Promise<Blob | null> {
    const { rows } = await this.deps.connection.query(`select * from blobs where hash = $1`, [hash]);

    return rows[0] ? toBlob(rows[0]) : null;
  }

  /** Deletes every blob nothing names, stored before `storedBefore`. A visit's upload names its blob while the visit is open: it has no report and its run has not finished. The age protects an upload made with the service token, which nothing names until a report or a start does. */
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
         union
         select hash from visit_uploads
           join station_runs using (station_run_id)
           join assembly_runs on assembly_runs.id = station_runs.assembly_run_id
           where station_runs.report is null and assembly_runs.finished_at is null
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
