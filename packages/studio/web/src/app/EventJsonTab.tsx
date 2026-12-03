import { useState } from "react";
import { eventTextOf, exampleEventOf } from "./event-json";
import type { StandInAction } from "./stand-in-report";
import styles from "./line.module.css";

interface EventJsonTabProps {
  floorVisitId: string | undefined;
  actions: StandInAction[];
}

export default function EventJsonTab({ floorVisitId, actions }: EventJsonTabProps) {
  if (floorVisitId === undefined) return <p>Waiting for the test floor to queue this visit.</p>;

  return <EventJsonEditor floorVisitId={floorVisitId} firstAction={actions[0]} />;
}

function EventJsonEditor({ floorVisitId, firstAction }: { floorVisitId: string; firstAction: StandInAction | undefined }) {
  const [text, setText] = useState(firstAction ? eventTextOf(exampleEventOf(floorVisitId, firstAction)) : "");

  return (
    <label>
      Event JSON
      <textarea className={styles.eventJson} spellCheck={false} rows={text.split("\n").length} value={text} onChange={(event) => setText(event.target.value)} />
    </label>
  );
}
