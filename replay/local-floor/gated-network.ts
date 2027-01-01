// The network between the local agents and the floor: every request goes into the floor's own server, and a test can hold one back, then let it through or lose it.
import { injectInto } from "../dispatch/inject.js";
import type { ReplayedFloor } from "../floor.js";

export interface Posted {
  kind?: string;
  phase?: string;
  status?: string;
  exitCode?: number;
}

export interface Held {
  body: Posted;
  deliver: () => void;
  lose: () => void;
}

type Holds = (path: string, body: Posted) => boolean;

export class GatedNetwork {
  private holding: Held | null = null;
  /** Every body posted to a sink, whether or not it reached the floor. */
  readonly sinkPosts: Posted[] = [];

  constructor(
    private readonly floor: ReplayedFloor,
    private readonly holds: Holds,
  ) {}

  get held(): Held | null {
    return this.holding;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const bytes = Buffer.from(await request.clone().arrayBuffer());
    const body = url.pathname.endsWith("/sink") ? (JSON.parse(bytes.toString("utf8")) as Posted) : {};

    if (url.pathname.endsWith("/sink")) this.sinkPosts.push(body);
    if (this.holds(url.pathname, body)) await this.hold(body);

    return this.deliver(request, url);
  };

  private hold(body: Posted): Promise<void> {
    return new Promise((resolve, reject) => {
      const release = (settle: () => void) => () => {
        this.holding = null;
        settle();
      };

      this.holding = { body, deliver: release(resolve), lose: release(() => reject(new Error("the floor cannot be reached"))) };
    });
  }

  private async deliver(request: Request, { pathname }: URL): Promise<Response> {
    const response = await injectInto(this.floor, request);

    // The floor takes up what a sink post reported on the next pass of its loop.
    if (pathname.endsWith("/sink")) await this.floor.loop.pass();

    return response;
  }
}
