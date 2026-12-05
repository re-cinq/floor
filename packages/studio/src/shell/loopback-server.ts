// Listening and closing for every server Studio runs: always on the loopback address, never on `0.0.0.0`, because what Studio serves writes files and starts processes.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export const LOOPBACK = "127.0.0.1";

/** Listens on the loopback address and resolves with the port bound; 0 picks a free one. A listen error rejects as it came. */
export function listenOnLoopback(server: Server, port: number): Promise<number> {
  return new Promise((listening, refused) => {
    server.once("error", refused);
    server.listen(port, LOOPBACK, () => listening((server.address() as AddressInfo).port));
  });
}

/** Drops the open connections, then stops listening. */
export function closeServer(server: Server): Promise<void> {
  return new Promise((closed) => (server.closeAllConnections(), server.close(() => closed())));
}

/** A port nobody listens on right now; another process may take it before the caller does. */
export async function freeLoopbackPort(): Promise<number> {
  const probe = createServer();
  const port = await listenOnLoopback(probe, 0);

  await closeServer(probe);

  return port;
}
