import { useEffect, useRef } from "react";
import type { TestReadResult } from "@/socket/studio-connection";
import { firstWaitingVisitIdOf } from "./run-overlay";

export function useSelectWaitingVisit(state: TestReadResult | undefined, selectedVisit: string | undefined, onSelectVisit: (visit: string) => void): void {
  const waitingId = firstWaitingVisitIdOf(state);
  const selection = useRef({ selectedVisit, onSelectVisit });
  selection.current = { selectedVisit, onSelectVisit };

  const lastWaitingId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!waitingId) return;
    const { selectedVisit: current, onSelectVisit: select } = selection.current;
    const followsLastWaiting = !current || current === lastWaitingId.current;
    lastWaitingId.current = waitingId;
    if (followsLastWaiting) select(waitingId);
  }, [waitingId]);
}
