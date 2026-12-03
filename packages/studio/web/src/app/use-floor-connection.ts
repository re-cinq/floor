import { useState } from "react";
import { useAskOnReopen } from "./use-ask-on-reopen";
import type { FloorConnection } from "@/socket/studio-connection";

/** What the test floor's address needs of a live connection. */
export interface TestFloorControls {
  floorConnection: () => Promise<FloorConnection>;
  reopened: (listener: () => void) => () => void;
}

/** The test floor's connection, or the reason it was refused; undefined until it arrives. */
export function useFloorConnection(controls: TestFloorControls | undefined): FloorConnection | string | undefined {
  const [connection, setConnection] = useState<FloorConnection | string>();

  const ask = () => void controls?.floorConnection().then(setConnection, (reason: Error) => setConnection(reason.message));

  useAskOnReopen(controls?.reopened, ask, [controls]);

  return connection;
}
