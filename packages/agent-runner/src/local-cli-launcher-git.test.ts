import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { describe, expect, it } from "vitest";
import { initFailure, REPO_URL, repoNeed, useLauncherHarness } from "./local-cli-launcher.fixtures.js";

describe("LocalCliLauncher with git needs", () => {
  const harness = useLauncherHarness();
  const { cliBodies: bodies, installFakeClaude, briefWith, endPosted, launch } = harness;

  const checkoutWith = (files: Record<string, string> = {}): string => {
    const checkout = harness.tempDir("launcher-checkout-");
    Object.entries(files).forEach(([file, text]) => writeFileSync(join(checkout, file), text));
    harness.checkouts.set(REPO_URL, checkout);

    return checkout;
  };

  it("posts only the init failure git need repo has no local checkout for https://github.com/acme/app when no checkout is known", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted();

    expect(bodies()).toEqual([initFailure(`git need repo has no local checkout for ${REPO_URL}`)]);
  });

  it.each([
    { kind: "a folder that does not exist", makeCheckout: (parent: string) => join(parent, "gone") },
    { kind: "a plain file", makeCheckout: (parent: string) => {
      const plainFile = join(parent, "app.txt");
      writeFileSync(plainFile, "not a folder");

      return plainFile;
    } },
  ])("posts only the init failure and links nothing when the checkout is $kind", async ({ makeCheckout }) => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    const checkout = makeCheckout(harness.tempDir("launcher-checkout-"));
    harness.checkouts.set(REPO_URL, checkout);

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted();

    expect({ bodies: bodies(), linked: existsSync(join(harness.root, "v1", "repo")) }).toEqual({
      bodies: [initFailure(`git need repo: local checkout ${checkout} is not a folder`)],
      linked: false,
    });
  });

  it("posts only the init failure and links nothing outside the visit folder when the need path is ../escaped", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    checkoutWith();

    await launch("v1", briefWith({ needs: repoNeed("../escaped") }));
    await endPosted();

    expect({ bodies: bodies(), escapedExists: existsSync(join(harness.root, "escaped")) }).toEqual({
      bodies: [initFailure("git need repo is outside the visit folder")],
      escapedExists: false,
    });
  });

  it("posts only the init failure could not link git need repo when repo is a plain file in the visit folder", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    checkoutWith();
    mkdirSync(join(harness.root, "v1"));
    writeFileSync(join(harness.root, "v1", "repo"), "not a link");

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted();

    expect(bodies()).toEqual([initFailure("could not link git need repo")]);
  });

  it("gives the CLI the checkout's README.md under repo/README.md when the need repo is linked", async () => {
    installFakeClaude({ printsWhatItSaw: true, reads: ["repo/README.md"] });
    checkoutWith({ "README.md": "# App" });

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted();

    expect((bodies()[0] as { files: object }).files).toEqual({ "repo/README.md": "# App" });
  });

  it("puts repo/notes.md written by the CLI into the checkout folder when the need repo is linked", async () => {
    installFakeClaude({ writes: { "repo/notes.md": "# Notes" } });
    const checkout = checkoutWith();
    const notesPath = join(checkout, "notes.md");

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted();

    expect(existsSync(notesPath) ? readFileSync(notesPath, "utf8") : undefined).toEqual("# Notes");
  });

  const seenFlags = (flag: string): string[] => {
    const { argv } = bodies()[0] as { argv: string[] };

    return argv.flatMap((arg, index) => (arg === flag ? [argv[index + 1]] : []));
  };

  it("runs the CLI with --add-dir <checkout> when the need repo is linked", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const checkout = checkoutWith();

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted();

    expect(seenFlags("--add-dir")).toEqual([checkout]);
  });

  it("runs the CLI with no --add-dir when the visit has no git need", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await launch("v1", briefWith());
    await endPosted();

    expect(seenFlags("--add-dir")).toEqual([]);
  });

  it.each([
    { gitAndGh: true, allowedTools: ["Bash(git:*)", "Bash(gh:*)"] },
    { gitAndGh: false, allowedTools: [] },
  ])("runs the CLI with allowed tools $allowedTools when gitAndGh is $gitAndGh", async ({ gitAndGh, allowedTools }) => {
    installFakeClaude({ printsWhatItSaw: true });
    harness.gitAndGh = gitAndGh;
    harness.useLauncher("acceptEdits");

    await launch("v1", briefWith());
    await endPosted();

    expect(seenFlags("--allowedTools")).toEqual(allowedTools);
  });

  it("gives the CLI the prompt Work in <root>/v1/repo when the prompt is Work in {repo_path} and the need repo is at repo", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    checkoutWith();
    const settings = { model: "claude-sonnet-4-6", prompt: "Work in {repo_path}", image: "unused" };

    await launch("v1", briefWith({ settings, needs: repoNeed() }));
    await endPosted();

    expect((bodies()[0] as { prompt: string }).prompt).toEqual(`Work in ${join(harness.root, "v1", "repo")}`);
  });

  const issueNeed = (): VisitBrief["needs"] => [{ name: "issue", kind: "file", path: "in/issue.json", url: `${harness.floorUrl}/blobs/sha256-issue` }];

  it("posts only the init failure git need repo has no local checkout when the file need issue after it answers 404", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    harness.blobsAnswerWith = 404;

    await launch("v1", briefWith({ needs: [...repoNeed(), ...issueNeed()] }));
    await endPosted();

    expect(bodies()).toEqual([initFailure(`git need repo has no local checkout for ${REPO_URL}`)]);
  });

  it("posts only the init failure could not fetch file need issue and links nothing when the git need repo after it has a valid checkout", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    checkoutWith();
    harness.blobsAnswerWith = 404;

    await launch("v1", briefWith({ needs: [...issueNeed(), ...repoNeed()] }));
    await endPosted();

    expect({ bodies: bodies(), linked: existsSync(join(harness.root, "v1", "repo")) }).toEqual({
      bodies: [initFailure("could not fetch file need issue")],
      linked: false,
    });
  });
});
