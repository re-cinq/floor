import { describe, expect, it, vi } from "vitest";
import { isAlive, LIFECYCLE_SUCCEEDED, pause, useLauncherHarness } from "./local-cli-launcher.fixtures.js";

describe("LocalCliLauncher.stop", () => {
  const harness = useLauncherHarness();
  const { posts, cliBodies: bodies, installFakeClaude, briefWith, endPosted, listEnded, launch, stop, pidOf } = harness;

  const lingering = { lines: ['{"step":1}'], lingerMs: 30_000, savesPid: true };

  const waitForPosts = (count: number) =>
    vi.waitFor(() => {
      if (posts.length < count) throw new Error("lines not posted yet");
    });

  it("posts nothing and lists nothing in ended when stop is called with no visit running", async () => {
    installFakeClaude();

    await stop();

    expect({ posted: bodies(), ended: await listEnded() }).toEqual({ posted: [], ended: [] });
  });

  it("resolves a second time with the process gone when stop is called twice on a running visit", async () => {
    installFakeClaude(lingering);
    await launch("v1", briefWith());
    const pid = await pidOf("v1");
    await stop();
    await stop();

    expect(isAlive(pid)).toEqual(false);
  });

  it("leaves the process gone, nothing more posted and nothing ended when stop is called on a lingering visit", async () => {
    installFakeClaude(lingering);
    await launch("v1", briefWith());
    const pid = await pidOf("v1");
    await waitForPosts(1);
    await stop();
    await pause(300);

    expect({ isAlive: isAlive(pid), posted: bodies(), ended: await listEnded() }).toEqual({ isAlive: false, posted: [{ step: 1 }], ended: [] });
  });

  it("leaves both processes gone and nothing more posted when stop is called on running v1 and v2", async () => {
    installFakeClaude(lingering);
    await launch("v1", briefWith());
    await launch("v2", briefWith({ visitId: "v2" }));
    const pids = [await pidOf("v1"), await pidOf("v2")];
    await waitForPosts(2);
    await stop();
    await pause(300);

    expect({ alive: pids.map(isAlive), posted: bodies(), ended: await listEnded() }).toEqual({ alive: [false, false], posted: [{ step: 1 }, { step: 1 }], ended: [] });
  });

  it("keeps the posts of a visit that finished and reported before stop was called", async () => {
    installFakeClaude({ lines: ['{"step":1}'] });
    await launch("v1", briefWith());
    await endPosted();
    await stop();
    await pause(300);

    expect({ posted: bodies(), ended: await listEnded() }).toEqual({ posted: [{ step: 1 }, LIFECYCLE_SUCCEEDED], ended: [] });
  });
});
