import { useState } from "react";
import type { Produced, StandInAction } from "./stand-in-report";

export interface Answer {
  chosen: StandInAction;
  choose: (outcome: string) => void;
  entered: Produced;
  setEntered: (entered: Produced) => void;
  picked: Produced;
  setPicked: (picked: Produced) => void;
}

export function useAnswer(actions: StandInAction[]): Answer {
  const [chosenOutcome, choose] = useState<string>();
  const [entered, setEntered] = useState<Produced>({});
  const [picked, setPicked] = useState<Produced>({});
  const chosen = actions.find((action) => action.outcome === chosenOutcome) ?? actions[0];

  return { chosen, choose, entered, setEntered, picked, setPicked };
}
