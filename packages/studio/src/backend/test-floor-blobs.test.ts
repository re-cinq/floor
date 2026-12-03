import { blobHashOf, MAX_BLOB_BYTES } from "@re-cinq/floor-assembly-lines";
import { chmod, mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBlobStore } from "../test-floor/blob-store.js";
import { answerOf, briefWith, draftRun, floorHarness, knownVisits, SERVICE_TOKEN, visitsKnowing, visitsOfStoppedRun, WAITING_VISIT_ID, waitingVisit } from "./test-floor.fixtures.js";
import type { TestFloorOptions } from "./test-floor-server.js";

const UPLOAD_TIMEOUT_MS = 10000;
const OTHER_VISIT_ID = "223e4567-e89b-42d3-a456-426614174001";
const UNHELD_HASH = `sha256-${"0".repeat(64)}`;

const getAs = (url: string, token: string): Promise<Response> => fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000) });

const uploadAs = (floor: { url: string }, token: string, body: BodyInit, contentType?: string): Promise<Response> =>
  fetch(`${floor.url}/blobs`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, ...(contentType && { "content-type": contentType }) },
    body,
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });

const briefOf = async (floor: { url: string }): Promise<{ token: string; needs: { url: string }[] }> =>
  (await (await briefWith(floor, SERVICE_TOKEN)).json()) as { token: string; needs: { url: string }[] };

const blobAs = (floor: { url: string }, token: string, hash: string): Promise<Response> => getAs(`${floor.url}/blobs/${hash}`, token);

const textAnswerOf = async (response: Response): Promise<{ status: number; contentType: string | null; text: string }> => ({
  status: response.status,
  contentType: response.headers.get("content-type"),
  text: await response.text(),
});

const answerWithStoredOf = async (response: Response, blobFolder: string): Promise<unknown> => ({ ...(await answerOf(response)), stored: await readdir(blobFolder) });

const missingBlobAnswer = (hash: string): unknown => ({
  status: 404,
  contentType: "application/problem+json",
  body: { type: "about:blank", title: "Not Found", status: 404, detail: `no blob "${hash}"` },
});

describe("test floor blobs route", () => {
  const harness = floorHarness();

  const visitFloor = async (options: Partial<TestFloorOptions>): Promise<{ floor: { url: string }; token: string }> => {
    const floor = await harness.start({ visits: knownVisits, ...options });

    return { floor, token: (await briefOf(floor)).token };
  };

  afterEach(async () => {
    await harness.cleanUp();
  });

  it("answers 404 no blob for a held hash the visit token was not given in its brief", async () => {
    const { blobs } = await harness.optionsWith();
    const { hash } = await blobs.store(Buffer.from("secret"), "text/plain");
    const { floor, token } = await visitFloor({ blobs });

    expect(await answerOf(await blobAs(floor, token, hash))).toEqual(missingBlobAnswer(hash));
  });

  it("answers 404 for held blob secret to the token of a visit that never read its brief", async () => {
    const { blobs, tokens } = await harness.optionsWith();
    const { hash } = await blobs.store(Buffer.from("secret"), "text/plain");
    const floor = await harness.start({ blobs, tokens, visits: knownVisits });

    expect(await answerOf(await blobAs(floor, tokens.mint(WAITING_VISIT_ID), hash))).toEqual(missingBlobAnswer(hash));
  });

  it("answers 404 no blob for the hash of a blob given to another visit", async () => {
    const draftFolder = await harness.tempFolder("test-floor-drafts-");
    await writeFile(join(draftFolder, "mine.md"), "MINE");
    await writeFile(join(draftFolder, "theirs.md"), "THEIRS");
    const otherVisit = { ...waitingVisit, floorVisitId: OTHER_VISIT_ID, needs: { draft: join(draftFolder, "theirs.md") } };
    const floor = await harness.start({ visits: visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: join(draftFolder, "mine.md") } }, otherVisit) });
    const own = (await (await briefWith(floor, SERVICE_TOKEN)).json()) as { token: string };
    await briefWith(floor, SERVICE_TOKEN, OTHER_VISIT_ID);

    expect(await answerOf(await blobAs(floor, own.token, blobHashOf(Buffer.from("THEIRS"))))).toEqual(missingBlobAnswer(blobHashOf(Buffer.from("THEIRS"))));
  });

  it("answers 200 with the bytes MINE to the own visit token for a given blob after its visit ended and its brief was refused", async () => {
    const draftFolder = await harness.tempFolder("test-floor-draft-");
    const draftPath = join(draftFolder, "draft.md");
    await writeFile(draftPath, "MINE");
    const needing = { ...waitingVisit, needs: { draft: draftPath } };
    let isEnded = false;
    const floor = await harness.start({ visits: { visitOf: (floorVisitId) => (isEnded ? visitsOfStoppedRun : visitsKnowing)(draftRun, needing).visitOf(floorVisitId) } });
    const { token } = await briefOf(floor);
    isEnded = true;
    await briefWith(floor, token);

    expect(await textAnswerOf(await blobAs(floor, token, blobHashOf(Buffer.from("MINE"))))).toEqual({ status: 200, contentType: "application/octet-stream", text: "MINE" });
  });

  it.each([
    { path: "not-a-hash", hash: "not-a-hash" },
    { path: "sha256-..%2F..%2Fetc", hash: "sha256-../../etc" },
    { path: "..%2F..%2Fsecret", hash: "../../secret" },
  ])("answers 404 no blob for $path to the visit token", async ({ path, hash }) => {
    const { floor, token } = await visitFloor({});

    expect(await answerOf(await blobAs(floor, token, path))).toEqual(missingBlobAnswer(hash));
  });

  it("answers 200 with the bytes DRAFT as octet-stream for the url of a file need in the brief", async () => {
    const draftFolder = await harness.tempFolder("test-floor-draft-");
    const draftPath = join(draftFolder, "draft.md");
    await writeFile(draftPath, "DRAFT");
    const floor = await harness.start({ visits: visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: draftPath } }) });
    const { token, needs } = await briefOf(floor);

    expect(await textAnswerOf(await getAs(needs[0].url, token))).toEqual({ status: 200, contentType: "application/octet-stream", text: "DRAFT" });
  });

  it("service token gets 404 no blob for a well-formed hash that is not held", async () => {
    const floor = await harness.start();

    expect(await answerOf(await blobAs(floor, SERVICE_TOKEN, UNHELD_HASH))).toEqual(missingBlobAnswer(UNHELD_HASH));
  });

  it.each([
    { name: "the bytes HELLO FLOOR for a held hash", bytes: Buffer.from("HELLO FLOOR"), text: "HELLO FLOOR" },
    { name: "an empty body for stored empty bytes", bytes: Buffer.alloc(0), text: "" },
  ])("service token gets 200 text/plain with $name", async ({ bytes, text }) => {
    const { blobs } = await harness.optionsWith();
    const { hash } = await blobs.store(bytes, "text/plain");
    const floor = await harness.start({ blobs });

    expect(await textAnswerOf(await blobAs(floor, SERVICE_TOKEN, hash))).toEqual({ status: 200, contentType: "text/plain", text });
  });

  it.each([
    { path: "not-a-hash", hash: "not-a-hash" },
    { path: "..%2F..%2Fsecret", hash: "../../secret" },
    { path: `sha256-${"A".repeat(64)}`, hash: `sha256-${"A".repeat(64)}` },
  ])("service token gets 404 no blob for $path", async ({ path, hash }) => {
    const root = await harness.tempFolder("test-floor-traversal-");
    const blobFolder = join(root, "outer", "blobs");
    await mkdir(blobFolder, { recursive: true });
    await writeFile(join(root, "secret"), "SECRET");
    const floor = await harness.start({ blobs: createBlobStore(blobFolder) });

    expect(await answerOf(await blobAs(floor, SERVICE_TOKEN, path))).toEqual(missingBlobAnswer(hash));
  });

  it("answers 401 and stores nothing for an upload without a bearer token", async () => {
    const blobFolder = await harness.tempFolder("test-floor-upload-");
    const floor = await harness.start({ blobs: createBlobStore(blobFolder) });
    const response = await fetch(`${floor.url}/blobs`, { method: "POST", body: "HELLO FLOOR", signal: AbortSignal.timeout(2000) });

    expect(await answerWithStoredOf(response, blobFolder)).toEqual({
      status: 401,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Unauthorized", status: 401, detail: "missing or invalid bearer token" },
      stored: [],
    });
  });

  it("answers 201 with the hash and size of NOTES for a service token upload", async () => {
    const floor = await harness.start();
    const bytes = Buffer.from("NOTES");

    expect(await answerOf(await uploadAs(floor, SERVICE_TOKEN, bytes))).toEqual({
      status: 201,
      contentType: "application/json",
      body: { hash: blobHashOf(bytes), size: 5 },
    });
  });

  it("answers 201 with the hash and size of NOTES and stores it as text/markdown for a visit token upload", async () => {
    const { blobs } = await harness.optionsWith();
    const { floor, token } = await visitFloor({ blobs });
    const bytes = Buffer.from("NOTES");
    const response = await uploadAs(floor, token, bytes, "text/markdown");
    const hash = blobHashOf(bytes);

    expect({ ...(await answerOf(response)), stored: await blobs.read(hash) }).toEqual({
      status: 201,
      contentType: "application/json",
      body: { hash, size: 5 },
      stored: { bytes, contentType: "text/markdown" },
    });
  });

  it("answers 201 and reads back NOTES as octet-stream for a visit token upload without a content-type", async () => {
    const { floor, token } = await visitFloor({});
    const bytes = Buffer.from("NOTES");
    const upload = await uploadAs(floor, token, bytes);
    const read = await blobAs(floor, SERVICE_TOKEN, blobHashOf(bytes));

    expect({ uploadStatus: upload.status, ...(await textAnswerOf(read)) }).toEqual({
      uploadStatus: 201,
      status: 200,
      contentType: "application/octet-stream",
      text: "NOTES",
    });
  });

  it("answers 400 with the refusal as detail and stores nothing for HELLO over a 4-byte cap", async () => {
    const blobFolder = await harness.tempFolder("test-floor-cap-");
    const { floor, token } = await visitFloor({ blobs: createBlobStore(blobFolder, 4) });
    const response = await uploadAs(floor, token, "HELLO");

    expect(await answerWithStoredOf(response, blobFolder)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: "blob of 5 bytes exceeds the 4-byte cap" },
      stored: [],
    });
  });

  it("answers 413 with the payload limit as detail and stores nothing for a body of one byte over the default cap", async () => {
    const blobFolder = await harness.tempFolder("test-floor-payload-cap-");
    const { floor, token } = await visitFloor({ blobs: createBlobStore(blobFolder) });
    const response = await uploadAs(floor, token, Buffer.alloc(MAX_BLOB_BYTES + 1));

    expect(await answerWithStoredOf(response, blobFolder)).toEqual({
      status: 413,
      contentType: "application/problem+json",
      body: {
        type: "about:blank",
        title: "Request Entity Too Large",
        status: 413,
        detail: "Payload content length greater than maximum allowed: 67108864",
      },
      stored: [],
    });
  }, 20000);

  it("answers 400 with the store's EACCES message when the blob folder cannot be written", async () => {
    const blobFolder = await harness.tempFolder("test-floor-locked-");
    const { floor, token } = await visitFloor({ blobs: createBlobStore(blobFolder) });

    await chmod(blobFolder, 0o500);
    const response = await uploadAs(floor, token, "HELLO").finally(() => chmod(blobFolder, 0o700));

    expect(await answerWithStoredOf(response, blobFolder)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: expect.stringMatching(/^EACCES: permission denied/) as unknown },
      stored: [],
    });
  });
});
