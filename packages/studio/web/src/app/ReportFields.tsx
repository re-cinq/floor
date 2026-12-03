import { Fragment } from "react";
import { masksOfPath } from "./file-mask";
import LabelledSelectField from "./LabelledSelectField";
import LabelledTextField from "./LabelledTextField";
import PathField from "./PathField";
import type { ListFolder } from "./PathPicker";
import type { Produced, ReportField } from "./stand-in-report";

type ReportFieldsProps = { fields: ReportField[]; entered: Produced; picked: Produced; setEntered: (entered: Produced) => void; setPicked: (picked: Produced) => void; listFolder: ListFolder | undefined };

export default function ReportFields({ fields, entered, picked, setEntered, setPicked, listFolder }: ReportFieldsProps) {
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
