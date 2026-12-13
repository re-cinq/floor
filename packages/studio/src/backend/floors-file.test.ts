import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFloors } from "./floors-file.js";

const folders: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function configWith(text?: string): void {
  const home = mkdtempSync(join(tmpdir(), "floors-file-"));

  folders.push(home);
  vi.stubEnv("XDG_CONFIG_HOME", home);
  if (text === undefined) return;
  mkdirSync(join(home, "floor-studio"));
  writeFileSync(join(home, "floor-studio", "floors.json"), text);
}

describe("readFloors", () => {
  it("lists no floors and no problem when floors.json is missing", () => {
    configWith();

    expect(readFloors()).toEqual({ floors: [] });
  });

  it.each(["{ not json", '{"name":"a"}', '[{"name":"a"}]'])("reports a problem and lists no floors for %s", (text) => {
    configWith(text);

    expect(readFloors()).toEqual({ floors: [], problem: expect.stringMatching(/floors\.json/) as unknown });
  });

  it("lists the floors in file order", () => {
    const floors = [{ name: "b", url: "http://b", token_env: "B" }, { name: "a", url: "http://a", token_env: "A" }];

    configWith(JSON.stringify(floors));

    expect(readFloors()).toEqual({ floors });
  });
});
