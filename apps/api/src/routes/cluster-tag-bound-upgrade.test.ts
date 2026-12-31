import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Server } from "@hapi/hapi";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryStores, createPool, loadSnapshot, migrate, openTestPool, persistMemoryStores, testDatabaseUrl, type PgPool } from "@floor/store";
import { buildDeps, memoryDeps, type Deps } from "../deps.js";
import { memoryConfig } from "../embed.js";
import { buildServer } from "../server.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET } from "../test-server.js";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../packages/store/migrations");
const LAST_MIGRATION_BEFORE = "0022";
const SCHEMA = "tag_bound_upgrade";
const TOKEN = "east-token-made-before-the-upgrade";
const TOKEN_HASH = createHash("sha256").update(TOKEN).digest("hex");
const HELD = ["kind:agent", "team:blue"];

const FIELDS_BEFORE = ["id", "tags", "build", "subsystem", "models", "paused", "pausedAt", "registeredAt", "lastSeenAt", "tokenHash"];

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

describe.each([
  { upgraded: "a migrated database", upgrade: upgradedDatabase },
  { upgraded: "a restored memory snapshot", upgrade: restoredSnapshot },
])("a cluster made before the upgrade, on $upgraded", ({ upgrade }) => {
  it("answers 204 to kind:agent alone and then to both tags it held at the upgrade, and 403 to team:red", async () => {
    const server = await upgrade();

    const statuses = [await registered(server, ["kind:agent"]), await registered(server, HELD), await registered(server, ["kind:agent", "team:red"])];

    expect(statuses).toEqual([204, 204, 403]);
  });
});

async function upgradedDatabase(): Promise<Server> {
  await (await openTestPool()).end();
  const admin = createPool(testDatabaseUrl());
  await admin.query(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`);
  const url = new URL(testDatabaseUrl());

  url.searchParams.set("options", `-c search_path=${SCHEMA}`);
  const pool: PgPool = createPool(url.toString());

  cleanups.push(
    () => admin.query(`drop schema if exists ${SCHEMA} cascade`).then(() => admin.end()),
    () => pool.end(),
  );
  await migrate(pool, await migrationsBefore());
  await pool.query(`insert into clusters (id, tags, token_hash) values ('east', $1::text[], $2)`, [HELD, TOKEN_HASH]);
  await migrate(pool);
  const deps = buildDeps(pool, config(url.toString()));

  cleanups.push(
    () => deps.notifier.close(),
    () => deps.databaseProbe.close(),
  );

  return serving(deps);
}

async function restoredSnapshot(): Promise<Server> {
  const before = createMemoryStores();
  const file = path.join(await scratchDir(), "state.json");
  const autosave = persistMemoryStores(before, { file, delayMs: 0 });
  await before.clusters().create("east", HELD, TOKEN_HASH);
  const { clusters } = before.state.clusters;
  const held = Object.entries(clusters[0]!).filter(([field]) => FIELDS_BEFORE.includes(field));

  clusters[0] = Object.fromEntries(held) as unknown as (typeof clusters)[number];
  await autosave.close();
  const { state } = await loadSnapshot(file);

  return serving(memoryDeps(createMemoryStores({ state }), config("memory")));
}

async function registered(server: Server, tags: string[]): Promise<number> {
  const response = await server.inject({ method: "PUT", url: "/clusters/east", headers: { authorization: `Bearer ${TOKEN}` }, payload: { tags } });

  return response.statusCode;
}


async function migrationsBefore(): Promise<string> {
  const dir = await scratchDir();
  const files = (await readdir(MIGRATIONS)).filter((name) => name.slice(0, LAST_MIGRATION_BEFORE.length) <= LAST_MIGRATION_BEFORE);

  await Promise.all(files.map((name) => copyFile(path.join(MIGRATIONS, name), path.join(dir, name))));

  return dir;
}

async function scratchDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "tag-bound-"));

  cleanups.push(() => rm(dir, { recursive: true, force: true }));

  return dir;
}

async function serving(deps: Deps): Promise<Server> {
  const server = await buildServer(deps, () => false);

  cleanups.push(() => server.stop());

  return server;
}

function config(databaseUrl: string) {
  return { ...memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "tag-bound-upgrade" }), databaseUrl };
}
