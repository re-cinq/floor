import { beforeEach, expect, it } from "vitest";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import { AGENT_DEFINITION_CHANGED, ClusterStore } from "./clusters.js";
import { DefinitionsStore } from "./definitions.js";
import { describeOnPostgres, setupTestPool } from "./pg-test-pool.js";
import { FIXED_NOW } from "./store-harness.fixtures.js";

const OLDER_HASH = "a".repeat(64);

function reviewerDescribing(description: string) {
  return { settings: { prompt: "Review the change.", config: { env: { description } } } };
}

function reorderedReviewerDescribing(description: string) {
  return { settings: { config: { env: { description } }, prompt: "Review the change." } };
}

describeOnPostgres("ClusterStore.recordHolding of a row hashed by an older rule", () => {
  const pool = setupTestPool();

  const clusters = () => new ClusterStore({ pool: pool(), now: () => FIXED_NOW });
  const definitions = () => new DefinitionsStore({ connection: pool() });
  const heldHashes = async () => (await clusters().holdings("reviewer")).map((holding) => holding.hash);
  const latestAndCount = async () => ({
    latest: (await definitions().latest("agent_definition", "reviewer"))?.body,
    versions: (await definitions().versions("agent_definition", "reviewer")).length,
  });

  beforeEach(async () => {
    await pool().query("truncate events, definitions, clusters restart identity cascade");
    await clusters().register("east", []);
    await pool().query("insert into definitions (kind, id, hash, body) values ('agent_definition', 'reviewer', $1, $2::jsonb)", [OLDER_HASH, JSON.stringify(reviewerDescribing("new"))]);
    await pool().query("insert into cluster_agent_definitions (cluster_id, definition_id, hash, body, applied_at) values ('east', 'reviewer', $1, $2::jsonb, $3)", [OLDER_HASH, JSON.stringify(reviewerDescribing("old")), FIXED_NOW]);
  });

  it("adopts nothing when cluster east repeats the body it last recorded for reviewer", async () => {
    const recorded = await clusters().recordHolding("east", "reviewer", reorderedReviewerDescribing("old"));
    const queued = await pool().query("select payload from events where name = $1", [AGENT_DEFINITION_CHANGED]);

    expect({
      recorded,
      ...(await latestAndCount()),
      held: await heldHashes(),
      queued: queued.rows,
    }).toEqual({
      recorded: { hash: OLDER_HASH, adopted: false },
      latest: reviewerDescribing("new"),
      versions: 1,
      held: [OLDER_HASH],
      queued: [],
    });
  });

  it("adopts the body described edited when cluster east last recorded old", async () => {
    const recorded = await clusters().recordHolding("east", "reviewer", reviewerDescribing("edited"));
    const hash = definitionHash(reviewerDescribing("edited"));

    expect({ recorded, ...(await latestAndCount()), held: await heldHashes() }).toEqual({
      recorded: { hash, adopted: true },
      latest: reviewerDescribing("edited"),
      versions: 2,
      held: [hash],
    });
  });

  it("moves east's holding to the hash of the old body once that body is put again", async () => {
    const put = await clusters().putAgentDefinition("reviewer", reviewerDescribing("old"));
    const recorded = await clusters().recordHolding("east", "reviewer", reviewerDescribing("old"));

    expect({ recorded, held: await heldHashes() }).toEqual({ recorded: { hash: put.hash, adopted: false }, held: [put.hash] });
  });
});
