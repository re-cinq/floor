import { useState } from "react";
import type { TestRunListings } from "@/socket/studio-connection";
import styles from "./line.module.css";
import { groupRunsByDay } from "./test-run-days";

interface TestRunPickerProps {
  runs: TestRunListings;
  onStart: () => void;
  onOpen: (run: string) => void;
}

const NEW_RUN = "";

export default function TestRunPicker({ runs, onStart, onOpen }: TestRunPickerProps) {
  const [chosen, setChosen] = useState(NEW_RUN);
  const choice = runs.some(({ run }) => run === chosen) ? chosen : NEW_RUN;
  const isNewRun = choice === NEW_RUN;

  return (
    <div className={styles.runPicker}>
      <label>
        Runs
        <select value={choice} onChange={(event) => setChosen(event.target.value)}>
          <option value={NEW_RUN}>New run</option>
          {groupRunsByDay(runs, new Date()).map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.runs.map((past) => (
                <option key={past.run} value={past.run}>
                  {new Date(past.startedAt).toLocaleTimeString([], { timeStyle: "short" })} · {past.ending?.outcome ?? past.status} · {folderName(past.folder)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => (isNewRun ? onStart() : onOpen(choice))}>
        {isNewRun ? "Start" : "Open"}
      </button>
    </div>
  );
}

function folderName(folder: string): string {
  return folder.slice(folder.lastIndexOf("/") + 1);
}
