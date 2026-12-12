import { useState } from "react";
import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import LabelledTextField from "./LabelledTextField";

/** Asks for an id and creates `experiments/<id>/`, starting from `copyOf` when given; a refusal never overwrites a folder. */
export default function NewExperiment({ studio, collection, onCreated, copyOf, onAsking }: { studio: StudioConnection; collection: CollectionView; onCreated: () => void; copyOf?: string; onAsking?: (asking: boolean) => void }) {
  const [asking, setAskingState] = useState(false);
  const [id, setId] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);

  const setAsking = (next: boolean) => {
    setAskingState(next);
    onAsking?.(next);
  };
  const verb = copyOf ? "Duplicate" : "Create";

  if (!asking) return <button type="button" onClick={() => setAsking(true)}>{copyOf ? "Duplicate" : "New experiment"}</button>;

  const startingPoint = (): Promise<Record<string, unknown>> =>
    copyOf ? studio.request("experiment.read", { experiment_id: copyOf }).then((read) => (read as { experiment: Record<string, unknown> }).experiment) : Promise.resolve(skeletonOf(collection));

  const create = () => {
    startingPoint().then((experiment) => studio.request("experiment.create", { experiment_id: id, experiment })).then(
      () => {
        setAsking(false);
        setId("");
        setRefusal(null);
        onCreated();
      },
      (reason: Error) => setRefusal(reason.message),
    );
  };

  return (
    <div>
      <LabelledTextField label="Experiment id" value={id} onChange={setId} />
      <button type="button" onClick={create}>{verb}</button>
      {refusal && <p role="alert">{refusal}</p>}
    </div>
  );
}

/** The experiment a New starts from: the first line of the pack, everything else for the editor to fill. */
function skeletonOf(collection: CollectionView): Record<string, unknown> {
  const firstLine = collection.lines.find(Boolean);

  return {
    line: firstLine?.id ?? "",
    station: "",
    runs_on: "local",
    subject: { repo: "", checks: [] },
    tasks: [],
    arms: [],
    replicates: 1,
    parallel: 1,
    budget_usd: 0,
    judge: { model: "" },
  };
}
