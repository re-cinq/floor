import { useState } from "react";
import { modelRowOf, type Effort, type ModelRow, type ModelsListing } from "@protocol";
import styles from "./experiment.module.css";
import LabelledTextField from "./LabelledTextField";
import type { Arm } from "./use-experiment-edit";

interface Props {
  rows: ModelRow[] | undefined;
  clis: ModelsListing["clis"];
  refusal: string | undefined;
  added: string[];
  arms: Arm[];
  agentModel: string | undefined;
  summary: string;
  onArms: (arms: Arm[]) => void;
  onAdd: (model: string) => void;
  onRefresh: () => void;
}

/** Every model the machine can run, one checkbox each; the ticked ones are the experiment's arms. */
export default function ModelPicker({ rows, clis, refusal, added, arms, agentModel, summary, onArms, onAdd, onRefresh }: Props) {
  const all = allRowsOf({ rows, clis, arms, added });
  const vendors = [...new Set(all.map((row) => row.vendor))];
  const armOf = (model: string) => arms.find((arm) => arm.model === model);
  const toggle = (model: string) => onArms(armOf(model) ? arms.filter((arm) => arm.model !== model) : [...arms, { model }]);
  const setEffort = (model: string, effort: string) => onArms(arms.map((arm) => (arm.model === model ? { model, ...(effort ? { effort: effort as Effort } : {}) } : arm)));

  return (
    <>
      <fieldset className={styles.models}>
        <legend>Models</legend>
        {vendors.map((vendor) => (
          <fieldset key={vendor} className={styles.vendor}>
            <legend>{vendor}</legend>
            {all.filter((row) => row.vendor === vendor).map((row) => (
              <ModelRowView key={row.model} row={row} arm={armOf(row.model)} isAgents={row.model === agentModel} onToggle={() => toggle(row.model)} onEffort={(effort) => setEffort(row.model, effort)} />
            ))}
          </fieldset>
        ))}
      </fieldset>
      <div className={styles.fields}>
        <AddModel all={all} arms={arms} onArms={onArms} onAdd={onAdd} />
        <button type="button" className={styles.quiet} onClick={onRefresh}>Refresh</button>
      </div>
      <p>{summary}</p>
      {refusal && <p role="alert">{refusal}</p>}
    </>
  );
}

function allRowsOf({ rows, clis, arms, added }: Pick<Props, "rows" | "clis" | "arms" | "added">): ModelRow[] {
  if (rows === undefined) return [];

  const listed = rows.map((row) => row.model);
  const unlisted = [...new Set([...arms.map((arm) => arm.model), ...added])].filter((model) => !listed.includes(model));

  return [...rows, ...unlisted.map((model) => modelRowOf({ model, sources: [] }, clis))];
}

function AddModel({ all, arms, onArms, onAdd }: { all: ModelRow[]; arms: Arm[]; onArms: Props["onArms"]; onAdd: Props["onAdd"] }) {
  const [name, setName] = useState("");

  const add = () => {
    const model = name.trim();

    if (!model) return;
    if (!arms.some((arm) => arm.model === model)) onArms([...arms, { model }]);
    if (!all.some((row) => row.model === model)) onAdd(model);
    setName("");
  };

  return <LabelledTextField label="Add a model" value={name} onChange={setName} addon={<button type="button" onClick={add}>Add</button>} />;
}

function ModelRowView({ row, arm, isAgents, onToggle, onEffort }: { row: ModelRow; arm: Arm | undefined; isAgents: boolean; onToggle: () => void; onEffort: (effort: string) => void }) {
  return (
    <div className={styles.model}>
      <label>
        <input type="checkbox" checked={arm !== undefined} disabled={row.unavailable !== undefined && arm === undefined} onChange={onToggle} />
        {row.model}
      </label>
      <span className={styles.detail}>{priceOf(row)}</span>
      <span className={styles.detail}>{row.sources.join(", ")}</span>
      <select aria-label={`Effort of ${row.model}`} disabled={arm === undefined} value={arm?.effort ?? ""} onChange={(event) => onEffort(event.target.value)}>
        <option value="">Default</option>
        {row.efforts.map((effort) => <option key={effort} value={effort}>{effort}</option>)}
      </select>
      <div className={styles.detail}>
        {isAgents && <span>agent's model </span>}
        {row.unavailable && <span>{row.unavailable}</span>}
      </div>
    </div>
  );
}

function priceOf({ price }: ModelRow): string {
  return price ? `$${price.inputPerMillion} in, $${price.outputPerMillion} out per million` : "unpriced";
}
