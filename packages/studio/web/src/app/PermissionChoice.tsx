import { useId } from "react";

export type Permission = "acceptEdits" | "bypass";

const PERMISSION_LABELS: [Permission, string][] = [
  ["acceptEdits", "acceptEdits"],
  ["bypass", "bypass, as in the pod"],
];

/** The permission the agent works under, chosen from radios. */
export default function PermissionChoice({ value, onChange }: { value: Permission; onChange: (permission: Permission) => void }) {
  const name = useId();

  return (
    <fieldset role="radiogroup">
      <legend>Permission</legend>
      {PERMISSION_LABELS.map(([permission, label]) => (
        <label key={permission}>
          <input type="radio" name={name} checked={value === permission} onChange={() => onChange(permission)} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
