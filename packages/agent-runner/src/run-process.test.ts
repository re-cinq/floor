import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runProcess, type RunLine } from "./run-process.js";

describe("runProcess", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function makeFolder(): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), "run-process-folder-"));
    tempDirs.push(folder);

    return folder;
  }

  async function fakeClaude(script: string): Promise<{ folder: string; bin: string }> {
    const folder = await makeFolder();
    const bin = await mkdtemp(join(tmpdir(), "run-process-bin-"));
    tempDirs.push(bin);
    await writeFile(join(bin, "claude"), script);
    await chmod(join(bin, "claude"), 0o755);

    return { folder, bin };
  }

  async function runToEnd(
    folder: string,
    bin: string,
  ): Promise<{ lines: RunLine[]; exitCode: number | null }> {
    const lines: RunLine[] = [];
    const { done } = runProcess(
      { command: ["claude", "--print"], folder, env: { PATH: `${bin}:${process.env.PATH}` } },
      (line) => lines.push(line),
    );
    const { exitCode } = await done;

    return { lines, exitCode };
  }

  it("reports both stdout lines and exit code 0 for a claude on PATH printing two JSON lines", async () => {
    const { folder, bin } = await fakeClaude(
      `#!/bin/sh\necho '{"type":"system"}'\necho '{"type":"result","result":"done"}'\n`,
    );
    const { lines, exitCode } = await runToEnd(folder, bin);

    expect({ lines, exitCode }).toEqual({
      lines: [
        { stream: "stdout", text: '{"type":"system"}' },
        { stream: "stdout", text: '{"type":"result","result":"done"}' },
      ],
      exitCode: 0,
    });
  });

  it("reports exit code null after cancel() stops a claude sleeping 30 seconds after one line", async () => {
    const { folder, bin } = await fakeClaude(`#!/bin/sh\necho '{"type":"system"}'\nsleep 30\n`);
    const lines: RunLine[] = [];

    const running = runProcess(
      { command: ["claude", "--print"], folder, env: { PATH: `${bin}:${process.env.PATH}` } },
      (line) => {
        lines.push(line);
        running.cancel();
      },
    );
    const { exitCode } = await running.done;

    expect({ lines, exitCode }).toEqual({
      lines: [{ stream: "stdout", text: '{"type":"system"}' }],
      exitCode: null,
    });
  }, 5000);

  it("reports stdout and stderr lines tagged by stream and exit code 1 for a claude failing with not logged in", async () => {
    const { folder, bin } = await fakeClaude(
      `#!/bin/sh\necho '{"type":"system"}'\necho 'Error: not logged in' >&2\nexit 1\n`,
    );
    const { lines, exitCode } = await runToEnd(folder, bin);

    const byStream = [...lines].sort((first, second) => first.stream.localeCompare(second.stream));
    expect({ lines: byStream, exitCode }).toEqual({
      lines: [
        { stream: "stderr", text: "Error: not logged in" },
        { stream: "stdout", text: '{"type":"system"}' },
      ],
      exitCode: 1,
    });
  });

  it("ends a claude that ignores SIGTERM when cancel() is given SIGKILL", async () => {
    const { folder, bin } = await fakeClaude(`#!/bin/sh\ntrap '' TERM\necho ready\nsleep 30\nsleep 30\n`);
    const running = runProcess(
      { command: ["claude", "--print"], folder, env: { PATH: `${bin}:${process.env.PATH}` } },
      () => {
        running.cancel();
        running.cancel("SIGKILL");
      },
    );

    expect(await running.done).toEqual({ exitCode: null });
  });

  it("ends with exit code 0 after cancel() when a claude starts a 30 second sleep on TERM and exits", async () => {
    const { folder, bin } = await fakeClaude(
      `#!/bin/sh\ntrap 'sleep 30 & exit 0' TERM\necho ready\nwhile :; do sleep 0.05; done\n`,
    );
    const running = runProcess(
      { command: ["claude", "--print"], folder, env: { PATH: `${bin}:${process.env.PATH}` } },
      () => running.cancel(),
    );

    expect(await running.done).toEqual({ exitCode: 0 });
  });

  it("does nothing when cancel() is called after a claude printing one line has exited", async () => {
    const { folder, bin } = await fakeClaude(`#!/bin/sh\necho '{"type":"system"}'\n`);
    const running = runProcess(
      { command: ["claude", "--print"], folder, env: { PATH: `${bin}:${process.env.PATH}` } },
      () => {},
    );
    await running.done;

    expect(() => running.cancel()).not.toThrow();
  });

  it("ends with the could-not-start error and no throw when cancel() is called on the missing program floor-no-such-cli-xyz", async () => {
    const folder = await makeFolder();
    const running = runProcess({ command: ["floor-no-such-cli-xyz"], folder, env: {} }, () => {});

    running.cancel();

    expect(await running.done).toEqual({
      exitCode: null,
      error: "could not start floor-no-such-cli-xyz: spawn floor-no-such-cli-xyz ENOENT",
    });
  });

  it("reports stdout lines hello and world for cat given the input 'hello\\nworld'", async () => {
    const folder = await makeFolder();
    const lines: RunLine[] = [];

    const { done } = runProcess({ command: ["cat"], folder, input: "hello\nworld" }, (line) =>
      lines.push(line),
    );
    await done;

    expect(lines).toEqual([
      { stream: "stdout", text: "hello" },
      { stream: "stdout", text: "world" },
    ]);
  }, 5000);

  it("ends with exit code 0 and no stdin error for true given 8 MiB of input it never reads", async () => {
    const folder = await makeFolder();
    const input = "x".repeat(8 * 1024 * 1024);
    const stdinErrors: Error[] = [];
    const collectError = (error: Error) => stdinErrors.push(error);
    process.on("uncaughtException", collectError);

    const ending = await runProcess({ command: ["true"], folder, input }, () => {}).done;
    await new Promise((resolve) => setTimeout(resolve, 50));
    process.off("uncaughtException", collectError);

    expect({ ending, stdinErrors }).toEqual({ ending: { exitCode: 0 }, stdinErrors: [] });
  }, 5000);

  it(
    "ends with exit code null and 'could not start floor-studio-no-such-agent: spawn floor-studio-no-such-agent ENOENT' when the program is not on PATH",
    async () => {
      const folder = await makeFolder();

      const { done } = runProcess(
        { command: ["floor-studio-no-such-agent"], folder, env: {} },
        () => {},
      );

      expect(await done).toEqual({
        exitCode: null,
        error: "could not start floor-studio-no-such-agent: spawn floor-studio-no-such-agent ENOENT",
      });
    },
    3000,
  );
});
