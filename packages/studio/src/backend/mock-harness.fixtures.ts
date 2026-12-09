import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import type { StudioContext } from "./requests.js";

export type HarnessName = "claude" | "codex";

export type HarnessHome = { context: Pick<StudioContext, "runEnv"> };

export type Reply = string | { exitCode: number; stderr: string };

export function installHarness(setup: HarnessHome, name: HarnessName, replies: Reply[]): { bin: string; spool: string } {
  const scratch = scratchOf(setup);
  const bin = join(scratch, `${name}-bin`);
  const spool = join(scratch, `${name}-spool`);
  const lastIndex = replies.length - 1;
  const deliver = name === "claude" ? 'cat "$reply"' : 'cp "$reply" "$out"';

  mkdirSync(bin);
  mkdirSync(spool);
  replies.forEach((reply, index) => writeReply(spool, index === lastIndex ? "last" : String(index + 1), name, reply));
  writeFileSync(join(bin, name), scriptOf(spool, deliver), { mode: 0o755 });

  return { bin, spool };
}

function scriptOf(spool: string, deliver: string): string {
  return `#!/bin/sh
PATH=/usr/bin:/bin:$PATH
spool=${spool}
count=$(cat "$spool/count" 2>/dev/null || echo 0)
count=$((count + 1))
echo $count > "$spool/count"
pwd > "$spool/pwd-$count"
printf '%s' "$*" > "$spool/argv-$count"
cat > "$spool/stdin-$count"
while [ $# -gt 0 ]; do
  [ "$1" = "--output-last-message" ] && out="$2"
  shift
done
reply="$spool/reply-$count"
[ -f "$reply" ] || reply="$spool/reply-last"
if [ -f "$reply.code" ]; then
  cat "$reply.stderr" >&2
  exit $(cat "$reply.code")
fi
${deliver}
`;
}

function writeReply(spool: string, suffix: string, name: HarnessName, reply: Reply): void {
  const file = join(spool, `reply-${suffix}`);

  if (typeof reply === "string") {
    writeFileSync(file, name === "claude" ? `${JSON.stringify({ type: "result", result: reply })}\n` : reply);

    return;
  }

  writeFileSync(file, "");
  writeFileSync(`${file}.code`, String(reply.exitCode));
  writeFileSync(`${file}.stderr`, reply.stderr);
}

/** The folder holding the first PATH folder of the context: where a fake CLI keeps its bin and spool. */
export function scratchOf({ context }: HarnessHome): string {
  const [bin = ""] = (context.runEnv?.PATH ?? "").split(delimiter);

  return dirname(bin);
}

