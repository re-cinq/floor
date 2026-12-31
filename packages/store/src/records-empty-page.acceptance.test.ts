import { expect, it } from "vitest";
import type { RecordTrail } from "./records.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const VISIT_A = "00000000-0000-4000-8000-00000000000a";
const FIXED_AT = new Date("2026-01-01T00:00:00Z");

describeOnEachStore("RecordsStore.list empty page", ({ records }) => {
  it("returns an empty page with null nextCursor when limit is 0", async () => {
    const trail: RecordTrail = records();

    await trail.append(VISIT_A, [{ kind: "log", body: { line: "hello" }, occurredAt: FIXED_AT }]);

    const page = await trail.list(VISIT_A, "log", { limit: 0 });

    expect(page).toEqual({ items: [], nextCursor: null });
  });
}, { needs: ["records"] });
