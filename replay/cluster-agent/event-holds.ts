// The events one tick claimed, each stopped at its first request that matches: the claim says how many there are, and they reach the matching request in the order claimed.
import { deferred } from "./deferred.js";
import { isClaim, type AgentRequest, type Intercept } from "./floor-http.js";

interface Claimed {
  id: string;
  name: string;
  payload: Record<string, unknown>;
}

const SETTLING = /^\/events\/([^/]+)\/(ack|fail)$/;

export class EventHolds {
  private claim: Claimed[] = [];
  private readonly gates: ReturnType<typeof deferred<Intercept>>[] = [];
  private readonly ended = new Map<string, ReturnType<typeof deferred<void>>>();
  private readonly waiting = deferred();

  constructor(private readonly matches: (request: AgentRequest) => boolean) {}

  /** The claimed events, in the order the floor handed them over. */
  get events(): readonly Claimed[] {
    return this.claim;
  }

  get allWaiting(): Promise<void> {
    return this.waiting.promise;
  }

  /** Lets the request of the event at this place go on. */
  open(index: number, then: Intercept): void {
    this.gates[index]!.resolve(then);
  }

  settled(eventId: string): Promise<void> {
    return this.endOf(eventId).promise;
  }

  readonly intercept: Intercept = async (request, send) => {
    if (isClaim(request)) return this.claimed(await send(request));
    const response = await this.passed(request, send);
    const [, eventId] = SETTLING.exec(request.path) ?? [];

    if (eventId) this.endOf(eventId).resolve();

    return response;
  };

  private async claimed(response: Response): Promise<Response> {
    const text = await response.clone().text();

    this.claim = text ? (JSON.parse(text) as Claimed[]) : [];

    return response;
  }

  private async passed(request: AgentRequest, send: (request: AgentRequest) => Promise<Response>): Promise<Response> {
    if (this.gates.length >= this.events.length || !this.matches(request)) return send(request);
    const gate = deferred<Intercept>();

    this.gates.push(gate);
    if (this.gates.length === this.events.length) this.waiting.resolve();

    return (await gate.promise)(request, send);
  }

  private endOf(eventId: string) {
    const end = this.ended.get(eventId) ?? deferred();

    this.ended.set(eventId, end);

    return end;
  }
}
