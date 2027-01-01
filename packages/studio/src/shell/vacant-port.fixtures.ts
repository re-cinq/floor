import { createServer } from "node:net";
import { enforce } from "@re-cinq/floor-assembly-lines";

const LOOPBACK = "127.0.0.1";
const FIRST_PORT = 10000;
const BLOCK_SIZE = 100;
const BLOCK_COUNT = 200;
const blockStart = FIRST_PORT + (process.pid % BLOCK_COUNT) * BLOCK_SIZE;
let handedOut = 0;

/** Not `listen(0)`: the kernel can give such a port to another listener or connection before the caller binds it. */
export async function vacantPort(tries = BLOCK_SIZE): Promise<number> {
  enforce(tries > 0, `every port from ${blockStart} to ${blockStart + BLOCK_SIZE - 1} is in use`);
  const port = nextInBlock();

  return listenAndClose(port).then(
    () => port,
    () => vacantPort(tries - 1),
  );
}

function nextInBlock(): number {
  return blockStart + (handedOut++ % BLOCK_SIZE);
}

function listenAndClose(port: number): Promise<void> {
  const probe = createServer();

  return new Promise((closed, refused) => {
    probe.once("error", refused);
    probe.listen(port, LOOPBACK, () => probe.close(() => closed()));
  });
}
