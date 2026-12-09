import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";

/** Points XDG_CONFIG_HOME at a temp folder unless a test already did, so a started run never writes the real last-tests.json; vi.unstubAllEnvs undoes it. */
export function isolateConfigHome(): void {
  if (process.env.XDG_CONFIG_HOME?.startsWith(tmpdir())) return;

  vi.stubEnv("XDG_CONFIG_HOME", mkdtempSync(join(tmpdir(), "floor-studio-config-")));
}
