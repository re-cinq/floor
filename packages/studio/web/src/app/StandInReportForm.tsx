import { Fragment, useId, useState } from "react";
import { masksOfPath } from "./file-mask";
import LabelledSelectField from "./LabelledSelectField";
import LabelledTextField from "./LabelledTextField";
import PathField from "./PathField";
import styles from "./stand-in-report-form.module.css";
import type { ListFolder } from "./PathPicker";
import { filesOf, producedOf, refusalOf, type Produced, type ReportField, type ReportOutcome } from "./stand-in-report";

export default function StandInReportForm({ outcome, description, fields, report, listFolder }: { outcome: string; description?: string; fields: ReportField[]; report: ReportOutcome; listFolder: ListFolder | undefined }) {
  const [entered, setEntered] = useState<Produced>({});
  const [picked, setPicked] = useState<Produced>({});
  const [refusal, setRefusal] = useState<string>();
  const descriptionId = useId();

  const submit = () => {
    const refused = refusalOf(fields, entered, picked);
    setRefusal(refused);
    if (refused) return;
    report({
      outcome,
      produced: producedOf(fields, entered),
      files: filesOf(fields, entered, picked),
    });
  };

  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <fieldset className={styles.outcome} aria-describedby={description ? descriptionId : undefined}>
        <legend>{outcome}</legend>
        {description && <p id={descriptionId}>{description}</p>}
        <ReportFields fields={fields} entered={entered} picked={picked} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
        <button type="button" onClick={submit}>
          {outcome}
        </button>
      </fieldset>
      {refusal && <p role="alert">{refusal}</p>}
    </form>
  );
}

type ReportFieldsProps = { fields: ReportField[]; entered: Produced; picked: Produced; setEntered: (entered: Produced) => void; setPicked: (picked: Produced) => void; listFolder: ListFolder | undefined };

export function ReportFields({ fields, entered, picked, setEntered, setPicked, listFolder }: ReportFieldsProps) {
  return fields.map((field) => (
    <Fragment key={field.name}>
      <EnteredField field={field} value={entered[field.name] ?? ""} onChange={(value) => setEntered({ ...entered, [field.name]: value })} />
      {field.kind === "file" && <PathField label={`${field.name} (file on disk)`} browseLabel={`Browse for ${field.name}`} mode="file" value={picked[field.name] ?? ""} onChange={(value) => setPicked({ ...picked, [field.name]: value })} listFolder={listFolder} masks={masksOfPath(field.path)} />}
    </Fragment>
  ));
}

function EnteredField({ field, value, onChange }: { field: ReportField; value: string; onChange: (value: string) => void }) {
  const { name, kind, enum: choices, description } = field;
  if (choices) return <LabelledSelectField label={name} options={choices} value={value} onChange={onChange} help={description} />;

  return <LabelledTextField label={kind === "file" ? `${name} (paste)` : name} value={value} onChange={onChange} help={description} />;
}
