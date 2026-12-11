import { useState } from "react";
import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import LabelledTextField from "./LabelledTextField";

/** A button that asks for an id and creates `experiments/<id>/`; a refusal shows beside it and nothing is overwritten. */
export default function NewExperiment({ studio, collection, onCreated }: { studio: StudioConnection; collection: CollectionView; onCreated: () => void }) {
  const [asking, setAsking] = useState(false);
  const [id, setId] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);

  if (!asking) return <button type="button" onClick={() => setAsking(true)}>New experiment</button>;

  const create = () => {
    studio.request("experiment.create", { experiment_id: id, experiment: skeletonOf(collection) }).then(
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
      <button type="button" onClick={create}>Create</button>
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
