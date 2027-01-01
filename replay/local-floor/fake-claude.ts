// A claude on PATH that notes that it started and runs until it is told which code to exit with.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = (folder: string) => `#!/bin/sh
echo $$ >> "${folder}/starts"
cat > /dev/null
while [ ! -f "${folder}/code" ]; do sleep 0.02; done
exit "$(cat "${folder}/code")"
`;

const EXECUTABLE = 0o755;

export class FakeClaude {
  readonly folder = mkdtempSync(join(tmpdir(), "replay-claude-"));

  constructor() {
    const file = join(this.folder, "claude");

    writeFileSync(file, script(this.folder));
    chmodSync(file, EXECUTABLE);
  }

  started(): number[] {
    const log = join(this.folder, "starts");

    return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(Number) : [];
  }

  exit(code: number): void {
    writeFileSync(join(this.folder, "code"), String(code));
  }

  close(): void {
    this.started().forEach(killIfAlive);
    rmSync(this.folder, { recursive: true, force: true });
  }
}

function killIfAlive(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // It has already exited.
  }
}
