import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { call, SERVICE_TOKEN, startFloorIn } from "./embedded-floor.fixtures.js";
import type { EmbeddedFloor } from "./embedded-floor.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const hashOf = (text: string): string => `sha256-${createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex")}`;

describe("floor.blob", () => {
  afterEach(() => vi.unstubAllEnvs());

  let scratch = "";
  let floor: EmbeddedFloor;

  beforeAll(async () => {
    scratch = mkdtempSync(join(tmpdir(), "floor-blob-request-"));
    mkdirSync(join(scratch, "folder"));
    writeFileSync(join(scratch, "evidence.json"), '{"passed": 3}');
    floor = await startFloorIn(join(scratch, "state"));
  });

  afterAll(async () => {
    await floor.stop();
    rmSync(scratch, { recursive: true, force: true });
  });

  const blobAnswer = (request: Record<string, unknown>, token: string = SERVICE_TOKEN, url: string = floor.url) =>
    answerFrame(JSON.stringify({ id: "b1", type: "floor.blob", source: request }), { ...IDLE_CONTEXT, floorConnection: { url, token } });

  it("stores the bytes of evidence.json under home as the blob of {\"passed\": 3} when the path is ~/evidence.json", async () => {
    vi.stubEnv("HOME", scratch);

    expect(await blobAnswer({ path: "~/evidence.json" })).toEqual({ id: "b1", type: "result", result: { hash: hashOf('{"passed": 3}') } });
  });

  it("refuses with no file at the path when the path does not exist", async () => {
    const missing = join(scratch, "missing.json");

    expect(await blobAnswer({ path: missing })).toEqual({ id: "b1", type: "refused", reason: `no file at ${missing}` });
  });

  it("refuses with no file at the path when the path is a folder", async () => {
    const folder = join(scratch, "folder");

    expect(await blobAnswer({ path: folder })).toEqual({ id: "b1", type: "refused", reason: `no file at ${folder}` });
  });

  it("refuses with no file at evidence.json when the path is relative", async () => {
    expect(await blobAnswer({ path: "evidence.json" })).toEqual({ id: "b1", type: "refused", reason: "no file at evidence.json" });
  });

  it("refuses the frame when it carries neither text nor path", async () => {
    expect(await blobAnswer({})).toEqual({ id: "b1", type: "refused", reason: "✖ give exactly one of text or path\n  → at source" });
  });

  it("refuses the frame when it carries both text and path", async () => {
    expect(await blobAnswer({ text: "{}", path: join(scratch, "evidence.json") })).toEqual({ id: "b1", type: "refused", reason: "✖ give exactly one of text or path\n  → at source" });
  });

  it("refuses with the floor is not running when text is given and there is no floor connection", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "b1", type: "floor.blob", source: { text: "{}" } }), IDLE_CONTEXT);

    expect(answer).toEqual({ id: "b1", type: "refused", reason: "the floor is not running" });
  });

  it("refuses with the floor refused the blob when the token is not-the-service-token", async () => {
    expect(await blobAnswer({ text: "{}" }, "not-the-service-token")).toMatchObject({ id: "b1", type: "refused", reason: expect.stringMatching(/^the floor refused the blob: 4\d\d /) });
  });

  it("refuses with cannot reach the floor when nothing listens at the floor url", async () => {
    expect(await blobAnswer({ text: "{}" }, SERVICE_TOKEN, "http://127.0.0.1:1")).toMatchObject({ id: "b1", type: "refused", reason: expect.stringMatching(/^cannot reach the floor at http:\/\/127\.0\.0\.1:1: /) });
  });

  it("answers the sha256 hash of the text and the floor serves that text back when text is given", async () => {
    const text = '{"passed": 3}';

    const answer = await blobAnswer({ text });
    const served = await call(floor, `/blobs/${hashOf(text)}`, {}, SERVICE_TOKEN);

    expect({ answer, served: await served.text() }).toEqual({ answer: { id: "b1", type: "result", result: { hash: hashOf(text) } }, served: text });
  });

  it("answers the sha256 hash of the file's bytes when a path is given", async () => {
    expect(await blobAnswer({ path: join(scratch, "evidence.json") })).toEqual({ id: "b1", type: "result", result: { hash: hashOf('{"passed": 3}') } });
  });
});
