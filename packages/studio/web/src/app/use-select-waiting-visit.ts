import { useEffect, useRef } from "react";
import type { TestReadResult } from "@/socket/studio-connection";
import { firstWaitingVisitIdOf } from "./run-overlay";

export function useSelectWaitingVisit(state: TestReadResult | undefined, selectedVisit: string | undefined, onSelectVisit: (visit: string) => void): void {
  const waitingId = firstWaitingVisitIdOf(state);
  const selection = useRef({ selectedVisit, onSelectVisit });
  selection.current = { selectedVisit, onSelectVisit };

  useEffect(() => {
    if (waitingId && !selection.current.selectedVisit) selection.current.onSelectVisit(waitingId);
  }, [waitingId]);
}
