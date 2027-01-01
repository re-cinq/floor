// The sample line as each start of the model needs it declared, the start that asks for it, and the watcher line that starts on a settled run.
import type { Item, LineBody } from "../../packages/store/src/types.js";

export type Ask = string | { argsOff: [number, number] } | { atEntry: string };
export type Door = "api" | "event";

export const APP_REPO = "github.com/re-cinq/app";
export const OPENED = "ticket.opened";
export const SETTLED = "internal.run.settled";

const SAMPLE: LineBody = {
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "abandoned", on: "always" },
  ],
};

const value = (ref: string): Item => ({ kind: "value", ref, by: "start" });

export interface Start {
  repo?: string;
  startItems: Record<string, Item>;
  entry?: string;
  payload: Record<string, string>;
}

interface Declared {
  line: LineBody;
  start: Start;
}

const ticketArgs: LineBody["args"] = { ticket: { kind: "value", subject: true } };
const gitArgs: LineBody["args"] = { target: { kind: "git", subject: true } };

function declared(args: LineBody["args"], template: Record<string, string>, start: Start): Declared {
  return { line: { ...SAMPLE, args, start: { on: [OPENED], args: template } }, start };
}

const ticketStart = (more: Partial<Start> = {}): Start => ({ startItems: { ticket: value("one") }, payload: { ticket: "one" }, ...more });

const ticketLine = (start: Start, template: Record<string, string> = { ticket: "{ticket}" }) => declared(ticketArgs, template, start);

const NAMED: Record<string, () => Declared> = {
  plain: () => ticketLine(ticketStart()),
  pinned: () => ticketLine(ticketStart()),
  strangeHash: () => ticketLine(ticketStart()),
  repoNamed: () => ticketLine(ticketStart({ repo: APP_REPO, payload: { ticket: "one", repo: APP_REPO } })),
  payloadRepo: () => ticketLine(ticketStart({ payload: { ticket: "one", repository: APP_REPO } })),
  repoRespelled: () => ticketLine(ticketStart({ repo: "github.com/Re-Cinq/App" })),
  extraItem: () => ticketLine(ticketStart({ startItems: { ticket: value("one"), note: value("kept") } })),
  templateUndeclared: () => ticketLine(ticketStart(), { ticket: "{ticket}", undeclared: "{ticket}" }),
  gitArgument: () => declared(gitArgs, { target: "{repository}@{head_ref}" }, { repo: APP_REPO, startItems: { target: { kind: "git", ref: `${APP_REPO}@main`, by: "start" } }, payload: { repository: APP_REPO, head_ref: "main" } }),
  gitArgumentNoRepo: () => declared(gitArgs, {}, { startItems: {}, payload: {} }),
};

const HASH_LENGTH = 64;

const ENTRIES: Record<string, string> = { ownEntry: "first", second: "second", exit: "done", failNode: "abandoned", unknown: "nowhere" };

const twoArgs: LineBody["args"] = { ...ticketArgs, note: { kind: "value" } };

export function declaredFor(ask: Ask): Declared {
  if (typeof ask === "string") return NAMED[ask]!();
  if ("argsOff" in ask) return offArgs(ask.argsOff[1]);

  return ticketLine(ticketStart({ entry: ENTRIES[ask.atEntry] }));
}

/** An earlier version of a line: the same walk, and one node no edge leads to. */
export const earlierOf = (line: LineBody): LineBody => ({ ...line, nodes: [...line.nodes, { id: "spare" }] });

export function followingLine(): LineBody {
  return { ...SAMPLE, args: { about: { kind: "value" } }, start: { on: [SETTLED], args: { about: "{runId}" } } };
}

/** One argument missing and, where one is to be of another kind, the ticket given as a file. */
function offArgs(miskind: number): Declared {
  const start = ticketStart(miskind > 0 ? { startItems: { ticket: { kind: "file", ref: "a".repeat(HASH_LENGTH), by: "start" } } } : {});

  return declared(twoArgs, { ticket: "{ticket}" }, start);
}
