import { useId, type ReactNode } from "react";
import styles from "./labelled-field.module.css";
import { externalUrlOf } from "./external-url";
import { OpenLink } from "./ExternalLink";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  addon?: ReactNode;
  error?: string;
  labelClass?: string;
  help?: string;
}

export default function LabelledTextField({ label, value, onChange, placeholder, addon, error, labelClass, help }: Props) {
  const inputId = useId();
  const errorId = useId();
  const helpId = useId();
  const describedBy = describedByOf({ help, error, helpId, errorId });
  // The input keeps its place in the tree whether or not an addon shows, so typing a URL does not remount it and lose focus.
  const effectiveAddon = addon ?? <OpenLinkOf value={value} label={label} />;

  return (
    <div className={`${styles.field} ${error ? styles.invalid : ""}`}>
      <label htmlFor={inputId} className={labelClass}>{label}</label>
      <div className={styles.group}>
        <input id={inputId} type="text" value={value} placeholder={placeholder} aria-invalid={error ? "true" : undefined} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />
        {effectiveAddon}
      </div>
      {help && <span id={helpId} className={styles.help}>{help}</span>}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

function OpenLinkOf({ value, label }: { value: string; label: string }) {
  const url = externalUrlOf(value);

  return url ? <OpenLink url={url} label={label} /> : null;
}

function describedByOf({ help, error, helpId, errorId }: { help?: string; error?: string; helpId: string; errorId: string }) {
  const ids = [help && helpId, error && errorId].filter(Boolean);

  return ids.join(" ") || undefined;
}
