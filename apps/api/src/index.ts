import { hostname } from "node:os";
import { createPool, migrate } from "@floor/store";
import { loadConfig } from "./config.js";
import { buildDeps } from "./deps.js";
import { startFloor } from "./start-floor.js";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = createPool(config.databaseUrl);

  await migrate(pool);
  const deps = buildDeps(pool, config);
  const floor = await startFloor({ deps, holder: `${hostname()}:${process.pid}` });
  console.log(`floor api listening on ${floor.uri}`);

  const shutDown = async (): Promise<void> => {
    await floor.stop();
    await pool.end();
  };

  process.once("SIGTERM", () => void shutDown());
  process.once("SIGINT", () => void shutDown());
}

await main();
