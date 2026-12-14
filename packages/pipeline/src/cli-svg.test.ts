import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const reviewLoopPath = fileURLToPath(new URL("../../../examples/cookbook/review-loop/assembly-line.yaml", import.meta.url));

describe("floor-pipeline svg", () => {
  it("exits 2 with the usage on stderr when no file is given", () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [cliPath, "svg"], { encoding: "utf8", env: { PATH: process.env.PATH } });

    expect({ status, stdout, mentionsUsage: stderr.includes("floor-pipeline <what to do>"), mentionsSvg: stderr.includes("svg <assembly-line.yaml>") }).toEqual({
      status: 2,
      stdout: "",
      mentionsUsage: true,
      mentionsSvg: true,
    });
  });

  it("writes the svg without contacting the floor when floor flags are given", () => {
    const out = join(mkdtempSync(join(tmpdir(), "line-svg-")), "line.svg");
    const flags = ["--out", out, "--width", "800", "--floor", "http://127.0.0.1:9", "--wait-ready", "1"];
    const { status, stdout, stderr } = spawnSync(process.execPath, [cliPath, "svg", reviewLoopPath, ...flags], { encoding: "utf8", env: { PATH: process.env.PATH } });

    expect({ status, stdout, stderr, startsWithSvg: readFileSync(out, "utf8").startsWith("<svg") }).toEqual({ status: 0, stdout: `wrote ${out}\n`, stderr: "", startsWithSvg: true });
  });
});
