import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WORKER_COLLECTION } from "./collection-view.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio } from "./studio.fixtures.js";

afterEach(closeStartedStudios);

const LOGGED_OUT_TEXT = "You are not logged into any GitHub hosts. To log in, run: gh auth login\n";
const LOGGED_IN_TEXT = "github.com\n  ✓ Logged in to github.com account ana (keyring)\n  - Active account: true\n  - Git operations protocol: https\n  - Token scopes: 'repo'\n";

function onlyFakeGh({ text, stream, exitCode }: { text: string; stream: "stdout" | "stderr"; exitCode: number }): string {
  const bin = join(mkdtempSync(join(tmpdir(), "floor-studio-fake-gh-")), "bin");
  const redirect = stream === "stderr" ? " >&2" : "";

  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nPATH=/usr/bin:/bin:$PATH\ncat <<'TEXT'${redirect}\n${text}TEXT\nexit ${exitCode}\n`, { mode: 0o755 });

  return bin;
}

async function githubStatusOn(path: string): Promise<unknown> {
  const studio = await startedStudio({ dir: collectionOnDisk(WORKER_COLLECTION), runEnv: { PATH: path } });
  const client = await openClient(studio.url, { token: studio.token });

  await client.next();
  client.send({ id: "g1", type: "github.status" });

  const answer = await client.next();

  return answer.type === "result" ? answer.result : answer;
}

describe("github.status", () => {
  it("answers state missing when gh is not on PATH", async () => {
    const emptyFolder = mkdtempSync(join(tmpdir(), "floor-studio-no-gh-"));

    expect(await githubStatusOn(emptyFolder)).toEqual({ state: "missing" });
  });

  it("answers state logged-out when gh prints it is not logged into any host and exits 1", async () => {
    const bin = onlyFakeGh({ text: LOGGED_OUT_TEXT, stream: "stderr", exitCode: 1 });

    expect(await githubStatusOn(bin)).toEqual({ state: "logged-out" });
  });

  it.each(["stdout", "stderr"] as const)("answers logged-in as ana on github.com when gh prints the login on %s and exits 0", async (stream) => {
    const bin = onlyFakeGh({ text: LOGGED_IN_TEXT, stream, exitCode: 0 });

    expect(await githubStatusOn(bin)).toEqual({ state: "logged-in", account: "ana", host: "github.com" });
  });
});
