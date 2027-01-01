import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { BodyReplay } from "./bodies-replay.js";
import { RewordedReplay } from "./reworded-replay.js";

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the bodies posted as an agent definition, on $name", (backend) => {
  let replay: BodyReplay;

  const start = async (definitionPosted: string[]) => {
    replay = await BodyReplay.open(backend, definitionPosted[0]!);
  };

  const post = () => replay.post();

  testModel({ checkFile: checkFile("posted"), module: "DEFINITIONS-POSTED-REPLAY", requests: ["definitionPosted"] }, { start, "definitions-body-is-refused": post, "definitions-body-is-accepted": post }, () => replay.readPosted());
});

describe.each(floorBackends)("the bodies a cluster reports as an agent definition, on $name", (backend) => {
  let replay: BodyReplay;

  const start = async (definitionReported: string[]) => {
    replay = await BodyReplay.open(backend, definitionReported[0]!);
  };

  const report = () => replay.report();

  testModel({ checkFile: checkFile("reported"), module: "DEFINITIONS-REPORTED-REPLAY", requests: ["definitionReported"] }, { start, "definitions-cluster-reports-body": report, "definitions-reported-body-is-not-adopted": report }, () => replay.readReported());
});

describe.each(floorBackends)("a station put again with other words, on $name", (backend) => {
  let replay: RewordedReplay;

  const start = async () => {
    replay = await RewordedReplay.open(backend);
  };

  const reword = () => replay.reword();

  const publish = () => replay.publish();

  testModel({ checkFile: checkFile("reworded"), module: "DEFINITIONS-REWORDED-REPLAY", requests: ["descriptionPutAsked"] }, { start, "definitions-description-is-reworded": reword, "contract-station-version-is-published": publish }, () => replay.read());
});
