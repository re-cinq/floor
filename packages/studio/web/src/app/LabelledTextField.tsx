import { useId, type ReactNode } from "react";
import styles from "./labelled-field.module.css";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  addon?: ReactNode;
  error?: string;
  labelClass?: string;
  help?: string;
}

export default function LabelledTextField({ label, value, onChange, addon, error, labelClass, help }: Props) {
  const inputId = useId();
  const errorId = useId();
  const helpId = useId();
  const describedBy = describedByOf({ help, error, helpId, errorId });
  const input = (
    <input id={inputId} type="text" value={value} aria-invalid={error ? "true" : undefined} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />
  );

  return (
    <div className={`${styles.field} ${error ? styles.invalid : ""}`}>
      <label htmlFor={inputId} className={labelClass}>{label}</label>
      {addon ? (
        <div className={styles.group}>
          {input}
          {addon}
        </div>
      ) : (
        input
      )}
      {help && <span id={helpId} className={styles.help}>{help}</span>}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

function describedByOf({ help, error, helpId, errorId }: { help?: string; error?: string; helpId: string; errorId: string }) {
  const ids = [help && helpId, error && errorId].filter(Boolean);

  return ids.join(" ") || undefined;
}
