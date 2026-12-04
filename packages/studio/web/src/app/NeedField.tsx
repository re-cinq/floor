import LabelledTextField from "./LabelledTextField";
import PathField from "./PathField";
import type { ListFolder, PathMode } from "./PathPicker";

const PATH_MODES: Partial<Record<string, PathMode>> = { git: "folder", file: "file" };

interface NeedFieldProps {
  name: string;
  kind: string;
  value: string;
  onChange: (value: string) => void;
  listFolder: ListFolder | undefined;
  error?: string;
  labelClass?: string;
}

export default function NeedField({ name, kind, listFolder, ...common }: NeedFieldProps) {
  const mode = PATH_MODES[kind];

  return mode ? <PathField {...common} label={name} mode={mode} browseLabel={`Browse for ${name}`} listFolder={listFolder} /> : <LabelledTextField {...common} label={name} />;
}
