import type { Run } from "@floor/store";
import { describe, expect, it } from "vitest";
import { RunFeed, type RunFeedDeps } from "./run-feed.js";

const RUN = { id: "11111111-2222-3333-4444-555555555555", finishedAt: null } as Run;

async function stoppedWhileSubscribing(): Promise<string[]> {
  const happened: string[] = [];
  let listening = (): void => undefined;
  const subscribed = new Promise<() => void>((resolve) => (listening = () => resolve(() => void happened.push("stopped listening"))));
  const notifier = { subscribe: () => subscribed, subscribeFloor: () => subscribed, close: async () => undefined };
  const journal = {} as RunFeedDeps["journal"];
  const viewer = { send: () => void happened.push("sent"), close: () => void happened.push("closed") };
  const feed = new RunFeed({ journal, notifier }, { run: RUN, after: 0, viewer });
  const started = feed.start();

  feed.stop();
  listening();
  await started;

  return happened;
}

describe("RunFeed, stopped while it subscribes", () => {
  it("stops listening once and sends nothing", async () => {
    expect(await stoppedWhileSubscribing()).toEqual(["stopped listening"]);
  });
});
