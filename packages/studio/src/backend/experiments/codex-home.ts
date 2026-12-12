import { mkdir, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Makes `folder` a codex home that holds the person's login alone: codex has no flag that leaves out their `AGENTS.md` and skills, and either would change what a cell measures. */
export async function makeCodexHome(folder: string, env: NodeJS.ProcessEnv): Promise<void> {
  const personal = env.CODEX_HOME ?? join(homedir(), ".codex");

  await mkdir(folder, { recursive: true });
  await symlink(join(personal, "auth.json"), join(folder, "auth.json"));
}
