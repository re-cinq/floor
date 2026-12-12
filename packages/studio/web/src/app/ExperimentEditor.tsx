import { useId, useState, type ReactNode } from "react";
import type { CollectionView, LineView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import fieldStyles from "./labelled-field.module.css";
import { useExperimentProblems } from "./use-experiment-problems";
import { useReadExperiment } from "./use-read-experiment";

interface Props {
  studio: StudioConnection;
  collection: CollectionView;
  experimentId: string;
}

/** The Line and Station an opened experiment runs, as dropdowns over the open collection. */
export default function ExperimentEditor({ studio, collection, experimentId }: Props) {
  const [line, setLine] = useState("");
  const [station, setStation] = useState("");
  const stations = stationNodes(collection.lines.find((candidate) => candidate.id === line));
  const isLineMissing = line !== "" && !collection.lines.some((candidate) => candidate.id === line);

  const experiment = useReadExperiment(studio, experimentId, (read) => {
    setLine(String(read.line));
    setStation(String(read.station));
  });
  const problems = useExperimentProblems(studio, experiment && { ...experiment, line, station });

  function chooseLine(lineValue: string) {
    const lineStations = stationNodes(collection.lines.find((candidate) => candidate.id === lineValue));

    setLine(lineValue);
    setStation(lineStations.find((node) => node.kind === "agent")?.id ?? "");
  }

  if (!experiment) return null;

  return (
    <div>
      <SelectField label="Line" value={line} onChange={chooseLine}>
        {isLineMissing && <option value={line} disabled />}
        {collection.lines.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.id}</option>)}
      </SelectField>
      <SelectField label="Station" value={station} onChange={setStation}>
        {stations.map((node) => <option key={node.id} value={node.id} disabled={node.kind === "human"}>{node.id}</option>)}
      </SelectField>
      <ProblemList problems={problems} />
    </div>
  );
}

function ProblemList({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;

  return (
    <ul aria-label="Problems">
      {problems.map((problem) => <li key={problem} className={fieldStyles.error}>{problem}</li>)}
    </ul>
  );
}

function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  const selectId = useId();

  return (
    <div className={fieldStyles.field}>
      <label htmlFor={selectId}>{label}</label>
      <select id={selectId} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </div>
  );
}

function stationNodes(line: LineView | undefined) {
  return (line?.nodes ?? []).filter((node) => node.kind);
}
