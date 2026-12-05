import { Fragment, useId } from "react";
import styles from "./answer-form.module.css";
import EditedNote from "./EditedNote";
import { masksOfPath } from "./file-mask";
import LabelledSelectField from "./LabelledSelectField";
import LabelledTextField from "./LabelledTextField";
import PathField from "./PathField";
import type { ListFolder } from "./PathPicker";
import { sideOf, type Produced, type ReportField, type Side, type Sides } from "./stand-in-report";

export type Was = { outcome?: string; entered: Produced; picked: Produced };

type ReportFieldsProps = { fields: ReportField[]; entered: Produced; picked: Produced; sides: Sides; setSide: (name: string, side: Side) => void; was?: Was; setEntered: (entered: Produced) => void; setPicked: (picked: Produced) => void; listFolder: ListFolder | undefined };

export default function ReportFields({ fields, entered, picked, sides, setSide, was, setEntered, setPicked, listFolder }: ReportFieldsProps) {
  return fields.map((field) => (
    <Fragment key={field.name}>
      {field.kind === "file"
        ? <FileOutput field={field} side={sideOf(sides, field.name)} setSide={(side) => setSide(field.name, side)} entered={entered} picked={picked} was={was} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
        : <><EnteredField field={field} value={entered[field.name] ?? ""} onChange={(value) => setEntered({ ...entered, [field.name]: value })} /><ChangedNote name={field.name} current={entered} before={was?.entered} /></>}
    </Fragment>
  ));
}

type FileOutputProps = Omit<ReportFieldsProps, "fields" | "sides" | "setSide"> & { field: ReportField; side: Side; setSide: (side: Side) => void };

function FileOutput({ field, side, setSide, entered, picked, was, setEntered, setPicked, listFolder }: FileOutputProps) {
  const { name, description } = field;
  const helpId = useId();

  return (
    <div className={styles.output}>
      <p className={styles.outputName}>{name}</p>
      {description && <p id={helpId} className={styles.help}>{description}</p>}
      <div role="radiogroup" aria-label={`${name}: give it as`} aria-describedby={description ? helpId : undefined} className={styles.switch}>
        <SideChoice groupName={name} label="Paste text" isChosen={side === "paste"} onChoose={() => setSide("paste")} />
        <SideChoice groupName={name} label="File on disk" isChosen={side === "disk"} onChoose={() => setSide("disk")} />
      </div>
      <ShownSide field={field} side={side} entered={entered} picked={picked} was={was} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
    </div>
  );
}

function ShownSide({ field, side, entered, picked, was, setEntered, setPicked, listFolder }: Omit<FileOutputProps, "setSide">) {
  const { name } = field;
  if (side === "paste") return <><LabelledTextField label={name} value={entered[name] ?? ""} onChange={(value) => setEntered({ ...entered, [name]: value })} /><ChangedNote name={name} current={entered} before={was?.entered} /></>;

  return <><PathField label={`${name} path`} browseLabel={`Browse for ${name}`} mode="file" value={picked[name] ?? ""} onChange={(value) => setPicked({ ...picked, [name]: value })} listFolder={listFolder} masks={masksOfPath(field.path)} /><ChangedNote name={name} current={picked} before={was?.picked} /></>;
}

function SideChoice({ groupName, label, isChosen, onChoose }: { groupName: string; label: string; isChosen: boolean; onChoose: () => void }) {
  return (
    <label>
      <input type="radio" name={`${groupName}-side`} checked={isChosen} onChange={onChoose} />
      {label}
    </label>
  );
}

function EnteredField({ field, value, onChange }: { field: ReportField; value: string; onChange: (value: string) => void }) {
  const { name, enum: choices, description } = field;
  if (choices) return <LabelledSelectField label={name} options={choices} value={value} onChange={onChange} help={description} />;

  return <LabelledTextField label={name} value={value} onChange={onChange} help={description} />;
}

function ChangedNote({ name, current, before }: { name: string; current: Produced; before: Produced | undefined }) {
  const old = before?.[name] ?? "";
  if (!before || (current[name] ?? "") === old) return null;

  return <EditedNote was={old} />;
}
