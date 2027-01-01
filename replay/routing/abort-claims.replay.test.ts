import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import type { Visit } from "../dispatch/aborts-world.js";
import { AbortClaimsReplay } from "./abort-claims-replay.js";

describe.each(floorBackends)("the claims of an abort on $name", (backend) => {
  let replay: AbortClaimsReplay;

  const start = async (visit: [Visit, string][], agentResource: Visit[]) => {
    replay = await AbortClaimsReplay.open(backend, visit[0]![0], agentResource);
  };

  const holderClaims = () => replay.holderClaims();
  const otherClaims = () => replay.otherClaims();

  afterAll(backend.close);
  testModel(
    { checkFile: new URL("abort-claims.maude", import.meta.url), module: "ROUTING-ABORT-CLAIMS-REPLAY", requests: ["routingExtraLeft"], leftOut: { facts: { startArrived: "every start holds it only so that no other start is made: it stands for a start somebody asks for, of which the floor keeps nothing" } } },
    { start, "routing-holder-claims-abort": holderClaims, "routing-other-worker-claims-abort": otherClaims },
    () => replay.read(),
  );
});
