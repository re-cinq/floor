// The network of a replay: a request of the code's own HTTP client, put into the floor's own server.
import type { ReplayedFloor } from "../floor.js";

const NO_CONTENT = 204;

export async function injectInto(floor: ReplayedFloor, request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const payload = Buffer.from(await request.arrayBuffer());
  const response = await floor.server.inject({ method: request.method, url: `${pathname}${search}`, headers: Object.fromEntries(request.headers), payload });
  const answered = response.statusCode === NO_CONTENT ? null : new Uint8Array(response.rawPayload);

  return new Response(answered, { status: response.statusCode, headers: { "content-type": String(response.headers["content-type"]) } });
}
