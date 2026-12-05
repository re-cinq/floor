import { useState } from "react";
import { enteredOfEvent, outputFieldsOf, isReport, outputsOf, type EventRead } from "./event-json";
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
  fill: (initial: InitialAnswer) => void;
}

export interface InitialAnswer {
  outcome: string;
  entered: Produced;
  picked: Produced;
}

export function useAnswer(actions: StandInAction[], initial: Partial<InitialAnswer> = {}): Answer {
  const { chosen, setChosenOutcome, entered, setEnteredProduced, picked, setPickedProduced, sides, setSides, eventText, setEventText, resetEventText } = useAnswerState(actions, initial);

  const setSide = (name: string, side: Side) => {
    setSides({ ...sides, [name]: side });
    resetEventText();
  };

  const fill = (filled: InitialAnswer) => {
    setChosenOutcome(filled.outcome);
    setEnteredProduced(filled.entered);
    setPickedProduced(filled.picked);
    setSides(initialSidesOf(fieldsOf(actionOf(actions, filled.outcome)), filled.entered, filled.picked));
    resetEventText();
  };

  const editEventText = (text: string, read: EventRead) => {
    setEventText(text);
    if ("refusal" in read) return;
    setChosenOutcome(read.outcome);
    setEnteredProduced(enteredOfEvent(entered, read.produced, outputFieldsOf(actions)));
  };

  const resettingAfter = <Value,>(set: (value: Value) => void) => (value: Value) => {
    set(value);
    resetEventText();
  };

  return {
    chosen, entered, picked, sides, eventText, editEventText, resetEventText, setSide, fill,
    choose: resettingAfter(setChosenOutcome),
    setEntered: resettingAfter(setEnteredProduced),
    setPicked: resettingAfter(setPickedProduced),
  };
}

function useAnswerState(actions: StandInAction[], { outcome, entered: initialEntered = {}, picked: initialPicked = {} }: Partial<InitialAnswer>) {
  const [chosenOutcome, setChosenOutcome] = useState(outcome);
  const [eventText, setEventText] = useState<string>();
  const [entered, setEnteredProduced] = useState<Produced>(initialEntered);
  const [picked, setPickedProduced] = useState<Produced>(initialPicked);
  const chosen = actionOf(actions, chosenOutcome) ?? actions[0];
  const [sides, setSides] = useState<Sides>(() => initialSidesOf(fieldsOf(chosen), initialEntered, initialPicked));

  return { chosen, setChosenOutcome, entered, setEnteredProduced, picked, setPickedProduced, sides, setSides, eventText, setEventText, resetEventText: () => setEventText(undefined) };
}

function actionOf(actions: StandInAction[], outcome: string | undefined): StandInAction | undefined {
  return actions.find((action) => action.outcome === outcome);
}

function fieldsOf(action: StandInAction | undefined) {
  return action && isReport(action) ? outputsOf(action) : [];
}
