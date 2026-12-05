import { useState } from "react";
import { enteredOfEvent, outputFieldsOf, type EventRead } from "./event-json";
import { initialSidesOf, type Produced, type Sides, type Side, type StandInAction } from "./stand-in-report";

export interface Answer {
  chosen: StandInAction;
  choose: (outcome: string) => void;
  entered: Produced;
  setEntered: (entered: Produced) => void;
  picked: Produced;
  setPicked: (picked: Produced) => void;
  sides: Sides;
  setSide: (name: string, side: Side) => void;
  eventText: string | undefined;
  editEventText: (text: string, read: EventRead) => void;
  resetEventText: () => void;
}

export interface InitialAnswer {
  outcome: string;
  entered: Produced;
  picked: Produced;
}

const blankAnswer: Partial<InitialAnswer> & Pick<InitialAnswer, "entered" | "picked"> = { entered: {}, picked: {} };

export function useAnswer(actions: StandInAction[], initial = blankAnswer): Answer {
  const [chosenOutcome, setChosenOutcome] = useState<string | undefined>(initial.outcome);
  const [eventText, setEventText] = useState<string>();
  const chosen = actions.find((action) => action.outcome === chosenOutcome) ?? actions[0];

  const resetEventText = () => setEventText(undefined);

  const resettingAfter = <Value,>(set: (value: Value) => void) => (value: Value) => {
    set(value);
    resetEventText();
  };

  const [entered, setEnteredProduced] = useState<Produced>(initial.entered);
  const [picked, setPickedProduced] = useState<Produced>(initial.picked);
  const [sides, setSides] = useState<Sides>(() => initialSidesOf(chosen.kind === "report" ? chosen.fields : [], initial.entered, initial.picked));

  const setSide = (name: string, side: Side) => {
    setSides({ ...sides, [name]: side });
    resetEventText();
  };

  const editEventText = (text: string, read: EventRead) => {
    setEventText(text);
    if ("refusal" in read) return;

    setChosenOutcome(read.outcome);
    setEnteredProduced(enteredOfEvent(entered, read.produced, outputFieldsOf(actions)));
  };

  return {
    chosen, entered, picked, sides, eventText, editEventText, resetEventText, setSide,
    choose: resettingAfter(setChosenOutcome),
    setEntered: resettingAfter(setEnteredProduced),
    setPicked: resettingAfter(setPickedProduced),
  };
}
