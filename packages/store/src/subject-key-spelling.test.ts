import { expect, it } from "vitest";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { Item, LineBody } from "./types.js";

const SPELLED = "github.com/Re-Cinq/Otto";
const LOWERED = "github.com/re-cinq/otto";
const OPENED = "github.pull_request.opened";
const LOWERED_KEY = "target:github.com/re-cinq/otto@main";
const SPELLED_KEY = "target:github.com/Re-Cinq/Otto@main";

const STARTED_BY_EVENT: LineBody = {
  entry: "done",
  exit: "done",
  start: { on: [OPENED], args: { target: "{repository}@{head_ref}" } },
  args: { target: { kind: "git", subject: true } },
  nodes: [{ id: "done" }],
  edges: [],
};

describeOnEachStore(
  "the subject key of a repository spelled two ways",
  (harness) => {
    const { store, definitions, seedDigestLine } = runScenarios(harness);

    const seedGitSubject = () => seedDigestLine({ target: { kind: "git", subject: true } });
    const startOn = (repo: string, kind: Item["kind"], ref: string) => store().start({ lineId: "digest", repo, startItems: { target: { kind, ref, by: "start" } } });

    const openKeys = async () => {
      const { items: openRuns } = await store().list({ open: true }, { limit: 10 });

      return openRuns.map((run) => run.subjectKey).sort();
    };

    it("joins Re-Cinq/Otto@main and re-cinq/otto@main into one open run keyed in lower case", async () => {
      await seedGitSubject();

      const first = await startOn(SPELLED, "git", `${SPELLED}@main`);
      const second = await startOn(LOWERED, "git", `${LOWERED}@main`);

      expect({ joined: [first.joined, second.joined], sameRun: second.run.id === first.run.id, keys: await openKeys() }).toEqual({ joined: [false, true], sameRun: true, keys: [LOWERED_KEY] });
    });

    it("keeps two runs for the branches Main and main", async () => {
      await seedGitSubject();

      await startOn(LOWERED, "git", `${LOWERED}@Main`);
      await startOn(LOWERED, "git", `${LOWERED}@main`);

      expect(await openKeys()).toEqual(["target:github.com/re-cinq/otto@Main", LOWERED_KEY]);
    });

    it("keeps two runs for a value subject spelled Re-Cinq/Otto@main and re-cinq/otto@main", async () => {
      await seedDigestLine({ target: { kind: "value", subject: true } });

      await startOn(LOWERED, "value", `${SPELLED}@main`);
      await startOn(LOWERED, "value", `${LOWERED}@main`);

      expect(await openKeys()).toEqual([SPELLED_KEY, LOWERED_KEY]);
    });

    it("joins the open run on re-cinq/otto@main for an event that spells it Re-Cinq/Otto", async () => {
      await definitions().put("line", "digest", STARTED_BY_EVENT);
      const first = await startOn(LOWERED, "git", `${LOWERED}@main`);

      const started = await harness.outside().startLines({ name: OPENED, payload: { repository: SPELLED, head_ref: "main" } });

      expect(started.map((result) => ({ joined: result.joined, id: result.run.id }))).toEqual([{ joined: true, id: first.run.id }]);
    });

    it("finds the open run for a git subject looked up as Re-Cinq/Otto@main", async () => {
      await seedGitSubject();
      const { run } = await startOn(LOWERED, "git", `${LOWERED}@main`);

      const found = await harness.outside().runFor({ repo: SPELLED, subjectKey: SPELLED_KEY });

      expect(found?.id).toBe(run.id);
    });

    it("finds nothing for a value subject looked up in another case", async () => {
      await seedDigestLine({ target: { kind: "value", subject: true } });
      await startOn(LOWERED, "value", `${LOWERED}@main`);

      expect(await harness.outside().runFor({ repo: LOWERED, subjectKey: SPELLED_KEY })).toBeNull();
    });

    it("lists the open run for a git subject asked for as Re-Cinq/Otto@main", async () => {
      await seedGitSubject();
      const { run } = await startOn(LOWERED, "git", `${LOWERED}@main`);

      const listed = await store().list({ subjectKey: SPELLED_KEY, open: true }, { limit: 10 });

      expect(listed.items).toMatchObject([{ id: run.id }]);
    });
  },
  { needs: ["runs", "definitions", "outside"] },
);
