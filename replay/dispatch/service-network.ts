// The network under the station SDK: every request goes into the floor's own server. A claim finds nothing until a step asks for one, and the brief waits for the step that says what happens next.
import type { ReplayedFloor } from "../floor.js";
import { injectInto } from "./inject.js";

const NO_CONTENT = 204;

export class ServiceNetwork {
  /** The claim the next step of a replay lets through to the floor. */
  private armed = false;
  private claimsSeen = 0;
  private brief: { deliver: () => void; lose: () => void } | null = null;
  /** The permanent fails the station sent, each of which counts an attempt that is no failed launch. */
  private permanentFails = 0;

  constructor(private readonly floor: ReplayedFloor) {}

  get briefHeld(): boolean {
    return this.brief !== null;
  }

  get claims(): number {
    return this.claimsSeen;
  }

  get deadLettered(): number {
    return this.permanentFails;
  }

  arm(): void {
    this.armed = true;
  }

  disarm(): void {
    this.armed = false;
  }

  deliverBrief(): void {
    this.brief?.deliver();
    this.brief = null;
  }

  loseBrief(): void {
    this.brief?.lose();
    this.brief = null;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);

    if (pathname === "/events/claim" && !this.takeClaim()) return new Response(null, { status: NO_CONTENT });
    if (pathname.endsWith("/brief")) await this.holdBrief();
    await this.countPermanentFail(pathname, request.clone());
    const response = await injectInto(this.floor, request);

    // The floor takes up what a worker posted, a report, on the next pass of its loop.
    if (pathname === "/events") await this.floor.loop.pass();

    return response;
  };

  private async countPermanentFail(pathname: string, request: Request): Promise<void> {
    if (!pathname.endsWith("/fail")) return;
    if ((await request.text()).includes('"permanent":true')) this.permanentFails += 1;
  }

  private takeClaim(): boolean {
    this.claimsSeen += 1;
    const { armed } = this;

    this.armed = false;

    return armed;
  }

  private holdBrief(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.brief = { deliver: resolve, lose: () => reject(new Error("the floor cannot be reached")) };
    });
  }
}
