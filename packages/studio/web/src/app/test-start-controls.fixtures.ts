import type { TestStartControls } from "./use-test-start";

export function testStartControls(overrides: Partial<TestStartControls> = {}): TestStartControls {
  return {
    preview: () => Promise.resolve({ asked: [], missing: [], blockers: [], startItems: {}, definitions: [], whoAnswers: [] }),
    start: () => Promise.resolve({ run: "run-1", folder: "/w/run-1" }),
    listFolder: () => Promise.resolve({ path: "/w", parent: null, folders: [], files: [] }),
    last: () => Promise.resolve({ workspace: "/w", entered: {} }),
    floorConnection: () => Promise.resolve({ url: "http://floor", token: "t", envPath: "/w/.floor-studio/floor.env" }),
    workers: () => Promise.resolve([]),
    githubStatus: () => Promise.resolve({ state: "missing" }),
    reopened: () => () => undefined,
    ...overrides,
  };
}
