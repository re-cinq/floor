import { useId } from "react";
import { jsonTokensOf } from "./json-tokens";
import styles from "./json-editor.module.css";

type JsonEditorProps = { label: string; value: string; onChange: (value: string) => void };

export default function JsonEditor({ label, value, onChange }: JsonEditorProps) {
  const id = useId();
  const lines = value.split("\n");

  return (
    <div className={styles.field}>
      <label htmlFor={id}>
        <span>{label}</span>
      </label>
      <div className={styles.editor}>
        <div className={styles.gutter} aria-hidden="true" data-gutter>
          {lines.map((line, index) => (
            <span key={line + index}>{index + 1}</span>
          ))}
        </div>
        <textarea id={id} data-code className={styles.text} spellCheck={false} wrap="off" rows={lines.length} value={value} onChange={(event) => onChange(event.target.value)} />
        <pre className={styles.colours} aria-hidden="true">
          {jsonTokensOf(value).map((token, index) => (
            <span key={index} data-kind={token.kind}>
              {token.text}
            </span>
          ))}
        </pre>
      </div>
    </div>
  );
}
