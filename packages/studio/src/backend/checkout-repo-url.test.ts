import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoUrlOfCheckout } from "./checkout-repo-url.js";

describe("repoUrlOfCheckout", () => {
  let scratch: string;

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), "floor-checkout-repo-url-"));
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  function folderNamed(name: string): string {
    const folder = join(mkdtempSync(join(scratch, "parent-")), name);
    mkdirSync(folder);

    return folder;
  }

  function git(folder: string, ...args: string[]): void {
    execFileSync("git", ["-C", folder, ...args]);
  }

  function checkoutNamed(name: string, origin?: string): string {
    const folder = folderNamed(name);
    git(folder, "init", "-q");
    if (origin !== undefined) git(folder, "remote", "add", "origin", origin);

    return folder;
  }

  it("answers the local url of the folder name when the folder is not a git repository", async () => {
    expect(await repoUrlOfCheckout(folderNamed("plain-folder"))).toBe("https://local/checkout/plain-folder");
  });

  it("answers the local url of the folder name when the repository has no origin remote", async () => {
    expect(await repoUrlOfCheckout(checkoutNamed("no-origin"))).toBe("https://local/checkout/no-origin");
  });

  it("answers the local url of the folder name when the repository has only a remote that is not origin", async () => {
    const folder = checkoutNamed("other-remote");
    git(folder, "remote", "add", "upstream", "https://github.com/acme/app.git");

    expect(await repoUrlOfCheckout(folder)).toBe("https://local/checkout/other-remote");
  });

  it.each(["/srv/git/app.git", "file:///srv/git/app.git"])("answers the local url of the folder name when origin is the local location %s", async (origin) => {
    expect(await repoUrlOfCheckout(checkoutNamed("local-origin", origin))).toBe("https://local/checkout/local-origin");
  });

  it("answers the local url of the folder name when origin is the unparseable https://[not-a-host/acme/app.git", async () => {
    expect(await repoUrlOfCheckout(checkoutNamed("broken-origin", "https://[not-a-host/acme/app.git"))).toBe("https://local/checkout/broken-origin");
  });

  it("answers the local url with the space and the hash percent-encoded when the folder is named my app#1", async () => {
    expect(await repoUrlOfCheckout(folderNamed("my app#1"))).toBe("https://local/checkout/my%20app%231");
  });

  it("answers the local url in lower case when the folder is named Plain-Folder", async () => {
    expect(await repoUrlOfCheckout(folderNamed("Plain-Folder"))).toBe("https://local/checkout/plain-folder");
  });

  it("answers the local url with the at sign percent-encoded when the folder is named app@work", async () => {
    expect(await repoUrlOfCheckout(folderNamed("app@work"))).toBe("https://local/checkout/app%40work");
  });

  const originForms = [
    { origin: "https://github.com/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "https://github.com/acme/app", expected: "https://github.com/acme/app" },
    { origin: "https://github.com/acme/app/", expected: "https://github.com/acme/app" },
    { origin: "git@github.com:acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "ssh://git@github.com:22/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "github.com:acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "git@github.com:/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "http://github.com/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "https://git.example.com:8443/acme/app.git", expected: "https://git.example.com/acme/app" },
    { origin: "git://github.com/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "https://github.com/acme/app.git?ref=main#readme", expected: "https://github.com/acme/app" },
    { origin: "git@github.com:acme/app.git?ref=main", expected: "https://github.com/acme/app" },
    { origin: "git@github.com:acme/app.git#readme", expected: "https://github.com/acme/app" },
    { origin: "git@github.com:acme/app.git?ref=main#readme", expected: "https://github.com/acme/app" },
    { origin: "git@github.com:acme/app/?x=1", expected: "https://github.com/acme/app" },
  ];

  it.each(originForms)("answers $expected when origin is $origin", async ({ origin, expected }) => {
    expect(await repoUrlOfCheckout(checkoutNamed("origin-forms", origin))).toBe(expected);
  });

  const originsWithSecret = [
    { origin: "https://someone:s3cret@github.com/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "https://s3cret@github.com/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "user:s3cret@github.com:acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "s3cret@github.com:acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "ssh://user:s3cret@github.com/acme/app.git", expected: "https://github.com/acme/app" },
    { origin: "https://user:s3cret@github.com:8443/acme/app.git", expected: "https://github.com/acme/app" },
  ];

  it.each(originsWithSecret)("answers $expected without the secret when origin is $origin", async ({ origin, expected }) => {
    expect(await repoUrlOfCheckout(checkoutNamed("origin-secret", origin))).toBe(expected);
  });

  it.each([...originForms, ...originsWithSecret])("answers no at sign and no secret when origin is $origin", async ({ origin }) => {
    expect(await repoUrlOfCheckout(checkoutNamed("origin-clean", origin))).not.toMatch(/@|s3cret/);
  });

  it("answers the local url of the folder name when the path holds an at sign, origin git@github.com:acme/app@v2.git", async () => {
    expect(await repoUrlOfCheckout(checkoutNamed("ref-in-path", "git@github.com:acme/app@v2.git"))).toBe("https://local/checkout/ref-in-path");
  });

  it("answers the local url of the folder name when origin is the unsupported ftp://example.com/acme/app.git", async () => {
    expect(await repoUrlOfCheckout(checkoutNamed("ftp-origin", "ftp://example.com/acme/app.git"))).toBe("https://local/checkout/ftp-origin");
  });

  it("answers the whole path when origin is git@gitlab.example.com:group/sub/app.git", async () => {
    expect(await repoUrlOfCheckout(checkoutNamed("nested-path", "git@gitlab.example.com:group/sub/app.git"))).toBe("https://gitlab.example.com/group/sub/app");
  });

  it("answers the url in lower case when origin is https://GitHub.com/Acme/App.git", async () => {
    expect(await repoUrlOfCheckout(checkoutNamed("mixed-case", "https://GitHub.com/Acme/App.git"))).toBe("https://github.com/acme/app");
  });

  it("refuses a folder that is not on disk", async () => {
    const missing = join(scratch, "missing");

    await expect(repoUrlOfCheckout(missing)).rejects.toThrow(new Error(`${missing} is not a folder on disk`));
  });

  it("refuses a path that is a file", async () => {
    const file = join(scratch, "app.txt");
    writeFileSync(file, "");

    await expect(repoUrlOfCheckout(file)).rejects.toThrow(new Error(`${file} is not a folder on disk`));
  });
});
