import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { TemplatesReplay } from "./templates-replay.js";

const OF_ITSELF = "a start here is only what a filled template asks for, and one arriving of itself meets no template; replay/starting/subjects replays it";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("an event that meets a start template, on $name", (backend) => {
  let replay: TemplatesReplay;

  const start = async (templateEvent: string[]) => {
    replay = await TemplatesReplay.open(backend, templateEvent);
  };

  const route = (payload: string) => replay.route(payload);

  testModel({ checkFile: new URL("templates.maude", import.meta.url), module: "PLACEHOLDERS-TEMPLATES-REPLAY", leftOut: { rules: { "start-arrives-for-subject": OF_ITSELF } } }, { start, "placeholder-event-fills-start-template": route, "placeholder-event-is-refused": route }, () => replay.read());
});
