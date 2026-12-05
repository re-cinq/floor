// Ports for tests that start a server: one held by a squatter, one known to be free.
import { createServer, type AddressInfo, type Server } from "node:net";

export const LOCAL_HOST = "127.0.0.1";

const squatters: Server[] = [];

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

export async function occupiedPort(): Promise<number> {
  const squatter = createServer();
  squatters.push(squatter);
  await new Promise<void>((resolve) => squatter.listen(0, LOCAL_HOST, resolve));

  return (squatter.address() as AddressInfo).port;
}

export async function vacantPort(): Promise<number> {
  const port = await occupiedPort();
  await closeServer(squatters.pop()!);

  return port;
}

export async function releaseSquatters(): Promise<void> {
  await Promise.all(squatters.splice(0).map(closeServer));
}

export function listenOutcome(port: number): Promise<string> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "error"));
    probe.listen(port, LOCAL_HOST, () => probe.close(() => resolve("listening")));
  });
}
