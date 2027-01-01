import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { MintsReplay, type Mint } from "./mints-replay.js";

describe.each(floorBackends)("the tokens a mint leaves a cluster, on $name", (backend) => {
  let replay: MintsReplay;

  const start = async (cluster: [string, unknown][], clusterToken: [string, number][], tokenMintAsked: [string, Mint][]) => {
    replay = await MintsReplay.open(backend, cluster.map(([id]) => id), clusterToken.map(([id]) => id), tokenMintAsked);
  };

  const minted = (cluster: string, mint: Mint) => replay.mint(cluster, mint);
  const firstUse = (cluster: string, count: number) => replay.use(cluster, count);

  afterAll(() => backend.close());

  testModel(
    {
      checkFile: new URL("mints.maude", import.meta.url),
      module: "DISTRIBUTION-MINTS-REPLAY",
      requests: ["tokenMintAsked"],
      leftOut: { facts: { tokenUnused: "the floor keeps no mark of a token's use: it stores the token a mint replaces and deletes it when the new one is first used, which clusterToken compares" } },
    },
    {
      start,
      "distribution-token-is-minted": minted,
      "distribution-new-token-is-first-used": firstUse,
    },
    () => replay.facts(),
  );
});
