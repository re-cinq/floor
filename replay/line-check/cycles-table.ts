// From each put rule of cycles.maude to the put of the line through the route. What a refusal named is kept here, for the floor keeps none of it.
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import { emptyFloor, postLine, type FloorBackend, type ReplayedFloor } from "./floor.js";

const LINE_ID = "cycled";

const REFUSED = 400;

const STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };

/** The content of the model, as the plain value the model gives: its name, or the flaw it was built from. */
type Content = string | Record<string, string>;

type Drafted = [string, Content];

const cycleOf = (station: { station?: string }): LineBody => ({
  entry: "first",
  exit: "done",
  args: {},
  nodes: [{ id: "first", ...station }, { id: "second", ...station }, { id: "done" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "second", to: "first", on: "success" },
    { from: "first", to: "done", on: "failed" },
  ],
});

export function cyclesTable(backend: FloorBackend) {
  let floor: ReplayedFloor;
  let drafted: Drafted[];
  let refusals: [Content, number][];

  const start = async (lineDraft: Drafted[]) => {
    floor = await emptyFloor(backend);
    drafted = lineDraft;
    refusals = [];
    const { definitions } = floor.deps;

    await definitions.put("station", "cycler", STATION);
  };

  const put = async (body: Content) => {
    const { status, errors } = await postLine(floor, LINE_ID, await bodyOf(floor, body));

    if (status === REFUSED) refusals = [[body, errors.length]];
  };

  const read = async () => {
    const { definitions } = floor.deps;
    const [versions, newest] = await Promise.all([definitions.versions("line", LINE_ID), definitions.latest("line", LINE_ID)]);
    const stored = (held: unknown[]) => held.map(() => ["floorWide", { hashOf: drafted[0]![1] }]);

    return { lineDraft: drafted, lineRefusal: refusals, lineVersionStored: stored(versions), lineLatest: stored(newest ? [newest] : []) };
  };

  return {
    read,
    table: { start, "lines-flawed-line-is-refused": put, "lines-line-is-created": put, "lines-same-content-is-put-again": put },
  };
}

async function bodyOf({ deps }: ReplayedFloor, content: Content): Promise<LineBody> {
  if (content === "markerCycle") return cycleOf({});
  if (typeof content !== "string" && "flawedBy" in content) return cycleOf({ station: "cycler" });
  const held = await deps.definitions.latest("station", "cycler");

  return cycleOf({ station: `cycler@${held!.hash}` });
}
