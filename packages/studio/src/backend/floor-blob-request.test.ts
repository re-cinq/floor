import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { floorHarness, knownVisits, SERVICE_TOKEN } from "./test-floor.fixtures.js";

const hashOf = (text: string): string => `sha256-${createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex")}`;

describe("floor.blob", () => {
  const harness = floorHarness();
  let scratch = "";

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), "floor-blob-request-"));
    mkdirSync(join(scratch, "folder"));
    writeFileSync(join(scratch, "evidence.json"), '{"passed": 3}');
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  afterEach(async () => {
    await harness.cleanUp();
  });

  const blobAnswer = async (request: Record<string, unknown>) => {
    const floor = await harness.start({ visits: knownVisits });
    const answer = await answerFrame(JSON.stringify({ id: "b1", type: "floor.blob", source: request }), { ...IDLE_CONTEXT, floorConnection: { url: floor.url, token: SERVICE_TOKEN } });

    return { answer, floor };
  };

  it("refuses with no file at the path when the path does not exist", async () => {
    const missing = join(scratch, "missing.json");

    const { answer } = await blobAnswer({ path: missing });

    expect(answer).toEqual({ id: "b1", type: "refused", reason: `no file at ${missing}` });
  });

  it("refuses with no file at the path when the path is a folder", async () => {
    const folder = join(scratch, "folder");

    const { answer } = await blobAnswer({ path: folder });

    expect(answer).toEqual({ id: "b1", type: "refused", reason: `no file at ${folder}` });
  });

  it("refuses with no file at evidence.json when the path is relative", async () => {
    const { answer } = await blobAnswer({ path: "evidence.json" });

    expect(answer).toEqual({ id: "b1", type: "refused", reason: "no file at evidence.json" });
  });

  it("refuses the frame when it carries neither text nor path", async () => {
    const { answer } = await blobAnswer({});

    expect(answer).toEqual({ id: "b1", type: "refused", reason: "✖ give exactly one of text or path\n  → at source" });
  });

  it("refuses the frame when it carries both text and path", async () => {
    const { answer } = await blobAnswer({ text: "{}", path: join(scratch, "evidence.json") });

    expect(answer).toEqual({ id: "b1", type: "refused", reason: "✖ give exactly one of text or path\n  → at source" });
  });

  it("refuses with the test floor is not running when text is given and there is no floor connection", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "b1", type: "floor.blob", source: { text: "{}" } }), IDLE_CONTEXT);

    expect(answer).toEqual({ id: "b1", type: "refused", reason: "the test floor is not running" });
  });

  it("refuses with the test floor refused the blob when the token is not-the-service-token", async () => {
    const floor = await harness.start({ visits: knownVisits });

    const answer = await answerFrame(JSON.stringify({ id: "b1", type: "floor.blob", source: { text: "{}" } }), { ...IDLE_CONTEXT, floorConnection: { url: floor.url, token: "not-the-service-token" } });

    expect(answer).toMatchObject({ id: "b1", type: "refused", reason: expect.stringMatching(/^the test floor refused the blob: 4\d\d /) });
  });

  it("refuses with cannot reach the test floor when nothing listens at the floor url", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "b1", type: "floor.blob", source: { text: "{}" } }), { ...IDLE_CONTEXT, floorConnection: { url: "http://127.0.0.1:1", token: SERVICE_TOKEN } });

    expect(answer).toMatchObject({ id: "b1", type: "refused", reason: expect.stringMatching(/^cannot reach the test floor at http:\/\/127\.0\.0\.1:1: /) });
  });

  it("answers the sha256 hash of the text and the floor serves that text back when text is given", async () => {
    const text = '{"passed": 3}';

    const { answer, floor } = await blobAnswer({ text });
    const served = await fetch(`${floor.url}/blobs/${hashOf(text)}`, { headers: { authorization: `Bearer ${SERVICE_TOKEN}` }, signal: AbortSignal.timeout(5000) });

    expect({ answer, served: await served.text() }).toEqual({ answer: { id: "b1", type: "result", result: { hash: hashOf(text) } }, served: text });
  });

  it("answers the sha256 hash of the file's bytes when a path is given", async () => {
    const { answer } = await blobAnswer({ path: join(scratch, "evidence.json") });

    expect(answer).toEqual({ id: "b1", type: "result", result: { hash: hashOf('{"passed": 3}') } });
  });
});
