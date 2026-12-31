import { expect, it } from "vitest";
import { openDigestLine, runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { Item } from "./types.js";

const LOWERED = "github.com/re-cinq/otto";
const SPELLED_KEY = "target:github.com/Re-Cinq/Otto@main";

describeOnEachStore(
  "a subject key two open runs answer to",
  (harness) => {
    const { store, definitions } = runScenarios(harness);

    const startAs = async (kind: Item["kind"], ref: string) => {
      await definitions().put("line", "digest", openDigestLine({ target: { kind, subject: true } }));

      return store().start({ lineId: "digest", repo: LOWERED, startItems: { target: { kind, ref, by: "start" } } });
    };

    it("finds the run kept as Re-Cinq/Otto@main before the git run kept in lower case", async () => {
      await startAs("git", `${LOWERED}@main`);
      const { run } = await startAs("value", "github.com/Re-Cinq/Otto@main");

      const found = await harness.outside().runFor({ repo: LOWERED, subjectKey: SPELLED_KEY });

      expect(found?.id).toBe(run.id);
    });
  },
  { needs: ["runs", "definitions", "outside"] },
);
