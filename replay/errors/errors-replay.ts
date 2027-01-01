// One replay of the requests that carry an id that cannot be one. A step sends every such request of its place, and records each different way they were answered: the status alone when the refusal also says what the spec says of it.
import type { ServerInjectOptions } from "@hapi/hapi";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

export type Place = "path" | "recordsPath" | "queryOrBody";

interface Answer {
  errors?: string[];
  items?: unknown[];
}

interface BadRequest {
  call: ServerInjectOptions;
  says: (answer: Answer) => boolean;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const NOT_AN_ID = "nope";
const PAST_BIGINT = "99999999999999999999";

const naming = (field: string) => ({ errors }: Answer) => errors?.some((error) => error.startsWith(`${field}:`)) ?? false;

const inPath = (url: string): BadRequest => ({ call: { method: "GET", url }, says: () => true });

const listingNothing = (answer: Answer) => answer.items?.length === 0;

const inQuery = (url: string, field: string): BadRequest => ({ call: { method: "GET", url }, says: naming(field) });

const REQUESTS: Record<Place, BadRequest[]> = {
  path: [inPath(`/events/${NOT_AN_ID}`), inPath(`/events/${PAST_BIGINT}`), inPath(`/assembly-runs/${NOT_AN_ID}`), inPath(`/station-runs/${NOT_AN_ID}`)],
  recordsPath: [{ call: { method: "GET", url: `/station-runs/${NOT_AN_ID}/records?kind=log` }, says: listingNothing }],
  queryOrBody: [
    inQuery(`/events?run=${NOT_AN_ID}`, "run"),
    inQuery(`/events?since=${NOT_AN_ID}`, "since"),
    inQuery(`/events?since=${PAST_BIGINT}`, "since"),
    inQuery(`/station-runs?run=${NOT_AN_ID}`, "run"),
    inQuery(`/costs?run=${NOT_AN_ID}&group=day`, "run"),
    { call: { method: "POST", url: "/events", payload: { name: "note", payload: {}, runId: NOT_AN_ID } }, says: naming("runId") },
  ],
};

export class ErrorsReplay {
  private answered: [Place, number | string][] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private asksLeft: Place[],
  ) {}

  static async open(backend: FloorBackend, asksLeft: Place[]): Promise<ErrorsReplay> {
    return new ErrorsReplay(await backend.empty(() => NOW, 1), asksLeft);
  }

  async ask(place: Place): Promise<void> {
    const answers = await Promise.all(REQUESTS[place].map((request) => this.answerTo(request)));

    this.answered.push(...[...new Set(answers)].map((answer): [Place, number | string] => [place, answer]));
    this.asksLeft = this.asksLeft.filter((left) => left !== place);
  }

  facts() {
    return { errorsAskLeft: this.asksLeft, errorsAnswered: this.answered };
  }

  private async answerTo({ call, says }: BadRequest): Promise<number | string> {
    const { statusCode, result } = await this.floor.server.inject({ ...call, headers: serviceHeaders() });

    return says((result ?? {}) as Answer) ? statusCode : `${statusCode} for ${call.url}`;
  }
}
