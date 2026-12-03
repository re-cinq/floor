import { useState } from "react";
import { enteredOfEvent, outputFieldsOf, type EventRead } from "./event-json";
import type { Produced, StandInAction } from "./stand-in-report";

export interface Answer {
  chosen: StandInAction;
  choose: (outcome: string) => void;
  entered: Produced;
  setEntered: (entered: Produced) => void;
  picked: Produced;
  setPicked: (picked: Produced) => void;
  eventText: string | undefined;
  editEventText: (text: string, read: EventRead) => void;
  resetEventText: () => void;
}

export function useAnswer(actions: StandInAction[]): Answer {
  const [chosenOutcome, setChosenOutcome] = useState<string>();
  const [entered, setEnteredProduced] = useState<Produced>({});
  const [eventText, setEventText] = useState<string>();
  const chosen = actions.find((action) => action.outcome === chosenOutcome) ?? actions[0];

  const choose = (outcome: string) => {
    setChosenOutcome(outcome);
    setEventText(undefined);
  };

  const setEntered = (next: Produced) => {
    setEnteredProduced(next);
    setEventText(undefined);
  };

  const editEventText = (text: string, read: EventRead) => {
    setEventText(text);
    if ("refusal" in read) return;

    setChosenOutcome(read.outcome);
    setEnteredProduced(enteredOfEvent(entered, read.produced, outputFieldsOf(actions)));
  };

  const resetEventText = () => setEventText(undefined);

  const [picked, setPicked] = useState<Produced>({});

  return { chosen, choose, entered, setEntered, picked, setPicked, eventText, editEventText, resetEventText };
}
