import { useState } from "react";
import EditedNote from "./EditedNote";
import NeedField from "./NeedField";
import { useInFlight } from "./use-in-flight";
import type { ListFolder } from "./PathPicker";
import type { VisitDetail } from "@/socket/studio-connection";

interface ReplayInputsFormProps {
  given: VisitDetail["given"];
  listFolder: ListFolder | undefined;
  onReplay: (needs: Record<string, string>) => unknown;
  onCancel: () => void;
}

export default function ReplayInputsForm({ given, listFolder, onReplay, onCancel }: ReplayInputsFormProps) {
  const [entered, setEntered] = useState(() => Object.fromEntries(given.map(({ name, ref }) => [name, ref])));
  const { isInFlight, track } = useInFlight();
  const changed = () => Object.fromEntries(given.filter(({ name, ref }) => entered[name] !== ref).map(({ name }) => [name, entered[name]]));

  return (
    <form onSubmit={(event) => { event.preventDefault(); track(onReplay(changed())); }}>
      {given.map(({ name, kind, ref }) => (
        <div key={name}>
          <NeedField name={name} kind={kind} value={entered[name]} onChange={(value) => setEntered({ ...entered, [name]: value })} listFolder={listFolder} />
          {entered[name] !== ref && <EditedNote was={ref} />}
        </div>
      ))}
      <button type="submit" disabled={isInFlight}>Run again with these inputs</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </form>
  );
}
