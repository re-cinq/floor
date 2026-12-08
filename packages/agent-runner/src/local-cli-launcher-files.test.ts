import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { describe, expect, it } from "vitest";
import { LIFECYCLE_SUCCEEDED, lifecycleFailed, sha256Of, useLauncherHarness } from "./local-cli-launcher.fixtures.js";

describe("LocalCliLauncher with files", () => {
  const harness = useLauncherHarness();
  const { cliBodies: bodies, installFakeClaude, briefWith, endPosted, launch } = harness;
  const issueNeed = (): VisitBrief["needs"] => [{ name: "issue", kind: "file", path: "in/issue.json", url: `${harness.floorUrl}/blobs/sha256-issue` }];
  const answerProduce = { name: "answer", kind: "file", path: "out/answer.md" } as const;
  const answerEvent = (text: string): object => ({ kind: "file", event: "produced.answer", uploaded: true, sha256: sha256Of(text) });

  it("gives the CLI the prompt Read <root>/v1/in/issue.json when the prompt is Read {issue_path} and the need issue is at in/issue.json", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    harness.servedBlobs.set("/blobs/sha256-issue", "{}");
    const settings = { model: "claude-sonnet-4-6", prompt: "Read {issue_path}", image: "unused" };

    await launch("v1", briefWith({ settings, needs: issueNeed() }));
    await endPosted();

    expect((bodies()[0] as { prompt: string }).prompt).toBe(`Read ${join(harness.root, "v1", "in/issue.json")}`);
  });

  it.each([
    ["its blob url answers 404", () => (harness.blobsAnswerWith = 404)],
    ["its blob url answers 500", () => (harness.blobsAnswerWith = 500)],
    ["the floor drops the connection for its blob", () => (harness.blobsDropConnection = true)],
  ])("posts only the init failure could not fetch file need issue when %s", async (scenario, breakBlob) => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    breakBlob();

    await launch("v1", briefWith({ needs: issueNeed() }));
    await endPosted();

    expect(bodies()).toEqual([{ kind: "lifecycle", phase: "init", status: "failed", reason: "could not fetch file need issue" }]);
  });

  it("gives the CLI the downloaded text under in/issue.json in its folder when the need issue is served", async () => {
    installFakeClaude({ printsWhatItSaw: true, reads: ["in/issue.json"] });
    harness.servedBlobs.set("/blobs/sha256-issue", '{"number":42}');

    await launch("v1", briefWith({ needs: issueNeed() }));
    await endPosted();

    expect((bodies()[0] as { files: object }).files).toEqual({ "in/issue.json": '{"number":42}' });
  });

  it("gives the CLI the downloaded text under ..notes/issue.json when the need issue is at that path inside its folder", async () => {
    installFakeClaude({ printsWhatItSaw: true, reads: ["..notes/issue.json"] });
    harness.servedBlobs.set("/blobs/sha256-issue", '{"number":42}');
    const dottedNeed: VisitBrief["needs"] = [{ name: "issue", kind: "file", path: "..notes/issue.json", url: `${harness.floorUrl}/blobs/sha256-issue` }];

    await launch("v1", briefWith({ needs: dottedNeed }));
    await endPosted();

    expect((bodies()[0] as { files: object }).files).toEqual({ "..notes/issue.json": '{"number":42}' });
  });

  it("uploads nothing and posts no file event when the CLI did not write the produce answer", async () => {
    installFakeClaude();

    await launch("v1", briefWith({ produces: [answerProduce] }));
    await endPosted();

    expect({ uploads: harness.uploads, bodies: bodies() }).toEqual({ uploads: [], bodies: [LIFECYCLE_SUCCEEDED] });
  });

  it("never reads the produce answer from disk when it is from output", async () => {
    installFakeClaude({ writes: { "out/answer.md": "# Answer" } });

    await launch("v1", briefWith({ produces: [{ ...answerProduce, from: "output" }] }));
    await endPosted();

    expect({ uploads: harness.uploads, bodies: bodies() }).toEqual({ uploads: [], bodies: [LIFECYCLE_SUCCEEDED] });
  });

  it("posts the line, the file event for answer, then the succeeded lifecycle when the CLI writes out/answer.md", async () => {
    installFakeClaude({ lines: ['{"step":1}'], writes: { "out/answer.md": "# Answer" } });

    await launch("v1", briefWith({ produces: [answerProduce] }));
    await endPosted();

    expect(bodies()).toEqual([{ step: 1 }, answerEvent("# Answer"), LIFECYCLE_SUCCEEDED]);
  });

  it("posts the line then the succeeded lifecycle and no file event when the upload of answer answers 500", async () => {
    installFakeClaude({ lines: ['{"step":1}'], writes: { "out/answer.md": "# Answer" } });
    harness.blobsAnswerWith = 500;

    await launch("v1", briefWith({ produces: [answerProduce] }));
    await endPosted();

    expect(bodies()).toEqual([{ step: 1 }, LIFECYCLE_SUCCEEDED]);
  });

  const FIRST_EVENT = { kind: "file", event: "produced.first", uploaded: true, sha256: sha256Of("# A") };
  const SECOND_EVENT = { kind: "file", event: "produced.second", uploaded: true, sha256: sha256Of("# B") };

  it.each([
    {
      name: "uploads only # B and posts the file event for second then succeeded when the upload of first answers 500",
      refuse: () => harness.refusedUploads.add("# A"),
      uploads: ["# B"],
      bodies: [SECOND_EVENT, LIFECYCLE_SUCCEEDED],
    },
    {
      name: "posts the file events for first and second then succeeded when the floor refuses the sink post of first",
      refuse: () => harness.refusedEvents.add("produced.first"),
      uploads: ["# A", "# B"],
      bodies: [FIRST_EVENT, SECOND_EVENT, LIFECYCLE_SUCCEEDED],
    },
  ])("$name", async ({ refuse, uploads, bodies: expectedBodies }) => {
    installFakeClaude({ writes: { "out/a.md": "# A", "out/b.md": "# B" } });
    refuse();

    await launch(
      "v1",
      briefWith({
        produces: [
          { name: "first", kind: "file", path: "out/a.md" },
          { name: "second", kind: "file", path: "out/b.md" },
        ],
      }),
    );
    await endPosted();

    expect({ uploads: harness.uploads, bodies: bodies() }).toEqual({ uploads, bodies: expectedBodies });
  });

  it("uploads the written answer and posts its file event before the failed lifecycle when the CLI exits 3", async () => {
    installFakeClaude({ lines: ['{"step":1}'], writes: { "out/answer.md": "# Partial" }, exitCode: 3 });

    await launch("v1", briefWith({ produces: [answerProduce] }));
    await endPosted();

    expect(bodies()).toEqual([{ step: 1 }, answerEvent("# Partial"), lifecycleFailed(3)]);
  });

  it("posts only the init failure and writes nothing outside the visit folder when the need issue has path ../escaped/issue.json", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    harness.servedBlobs.set("/blobs/sha256-issue", "{}");
    const escapingNeed: VisitBrief["needs"] = [{ name: "issue", kind: "file", path: "../escaped/issue.json", url: `${harness.floorUrl}/blobs/sha256-issue` }];

    await launch("v1", briefWith({ needs: escapingNeed }));
    await endPosted();

    expect({ bodies: bodies(), escapedExists: existsSync(join(harness.root, "escaped")) }).toEqual({
      bodies: [{ kind: "lifecycle", phase: "init", status: "failed", reason: "file need issue is outside the visit folder" }],
      escapedExists: false,
    });
  });

  it("uploads nothing and posts no file event when the produce answer has path ../secret.txt of an existing file", async () => {
    installFakeClaude();
    writeFileSync(join(harness.root, "secret.txt"), "secret");
    const escapingProduce = { name: "answer", kind: "file", path: "../secret.txt" } as const;

    await launch("v1", briefWith({ produces: [escapingProduce] }));
    await endPosted();

    expect({ uploads: harness.uploads, bodies: bodies() }).toEqual({ uploads: [], bodies: [LIFECYCLE_SUCCEEDED] });
  });

  it("posts only the init failure could not write file need issue when in is a plain file in the visit folder", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    harness.servedBlobs.set("/blobs/sha256-issue", "{}");
    mkdirSync(join(harness.root, "v1"));
    writeFileSync(join(harness.root, "v1", "in"), "not a folder");

    await launch("v1", briefWith({ needs: issueNeed() }));
    await endPosted();

    expect(bodies()).toEqual([{ kind: "lifecycle", phase: "init", status: "failed", reason: "could not write file need issue" }]);
  });
});
