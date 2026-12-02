import { useId } from "react";
import styles from "./labelled-field.module.css";

interface Props {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  help?: string;
}

export default function LabelledSelectField({ label, options, value, onChange, help }: Props) {
  const selectId = useId();
  const helpId = useId();

  return (
    <div className={styles.field}>
      <label htmlFor={selectId}>{label}</label>
      <select id={selectId} value={value} aria-describedby={help ? helpId : undefined} onChange={(event) => onChange(event.target.value)}>
        <option value="" />
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {help && <span id={helpId} className={styles.help}>{help}</span>}
    </div>
  );
}
