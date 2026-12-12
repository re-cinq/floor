import { useState } from "react";
import type { ModelRow } from "@protocol";
import type { Arm, Effort } from "./use-experiment-edit";

interface Props {
  rows: ModelRow[] | undefined;
  added: string[];
  arms: Arm[];
  agentModel: string | undefined;
  summary: string;
  onArms: (arms: Arm[]) => void;
  onAdd: (model: string) => void;
  onRefresh: () => void;
}

/** Every model the machine can run, one checkbox each; the ticked ones are the experiment's arms. */
export default function ModelPicker({ rows, added, arms, agentModel, summary, onArms, onAdd, onRefresh }: Props) {
  const [name, setName] = useState("");
  const listed = (rows ?? []).map((row) => row.model);
  const unlisted = [...new Set([...arms.map((arm) => arm.model), ...added])].filter((model) => !listed.includes(model));
  const all: ModelRow[] = rows === undefined ? [] : [...rows, ...unlisted.map((model) => ({ model, vendor: "claude" as const, sources: [], efforts: [] }))];
  const armOf = (model: string) => arms.find((arm) => arm.model === model);
  const toggle = (model: string) => onArms(armOf(model) ? arms.filter((arm) => arm.model !== model) : [...arms, { model }]);
  const setEffort = (model: string, effort: string) => onArms(arms.map((arm) => (arm.model === model ? { model, ...(effort ? { effort: effort as Effort } : {}) } : arm)));

  const add = () => {
    const model = name.trim();

    if (!model) return;
    if (!armOf(model)) onArms([...arms, { model }]);
    if (!all.some((row) => row.model === model)) onAdd(model);
    setName("");
  };

  return (
    <div>
      <fieldset aria-label="Models">
        {all.map((row) => (
          <ModelRowView key={row.model} row={row} arm={armOf(row.model)} isAgents={row.model === agentModel} onToggle={() => toggle(row.model)} onEffort={(effort) => setEffort(row.model, effort)} />
        ))}
      </fieldset>
      <label>Add a model <input type="text" value={name} onChange={(event) => setName(event.target.value)} /></label>
      <button type="button" onClick={add}>Add</button>
      <button type="button" onClick={onRefresh}>Refresh</button>
      <p>{summary}</p>
    </div>
  );
}

function ModelRowView({ row, arm, isAgents, onToggle, onEffort }: { row: ModelRow; arm: Arm | undefined; isAgents: boolean; onToggle: () => void; onEffort: (effort: string) => void }) {
  const price = row.price ? `$${row.price.inputPerMillion} in, $${row.price.outputPerMillion} out per million` : "unpriced";

  return (
    <div>
      <label>
        <input type="checkbox" checked={arm !== undefined} disabled={row.unavailable !== undefined} onChange={onToggle} />
        {row.model} <span>{row.vendor}</span>
      </label>
      <span>{row.sources.join(", ")}</span>
      <span>{price}</span>
      {isAgents && <span>agent's model</span>}
      <select aria-label={`Effort of ${row.model}`} disabled={arm === undefined} value={arm?.effort ?? ""} onChange={(event) => onEffort(event.target.value)}>
        <option value="">Default</option>
        {row.efforts.map((effort) => <option key={effort} value={effort}>{effort}</option>)}
      </select>
      {row.unavailable && <span>{row.unavailable}</span>}
    </div>
  );
}
