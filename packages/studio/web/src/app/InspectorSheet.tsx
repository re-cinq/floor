import { useState, type ReactNode } from "react";
import styles from "./line.module.css";

/** The bottom sheet every inspector sits in: its title with the Maximize toggle and, when the page allows it, Close, over the inspector's own content. With `fit` the sheet is only as tall as that content, up to the usual sheet height. */
export default function InspectorSheet({ label, heading, title, actions, fit, onClose, children }: { label: string; heading: string; title?: ReactNode; actions?: ReactNode; fit?: boolean; onClose?: () => void; children: ReactNode }) {
  const [isMaximized, setIsMaximized] = useState(false);

  return (
    <aside className={styles.inspector} aria-label={label} data-maximized={isMaximized ? "" : undefined} data-fit={fit ? "" : undefined}>
      <h2>{heading}</h2>
      {title && (
        <header>
          <div>{title}</div>
          {actions}
          <button type="button" aria-pressed={isMaximized} onClick={() => setIsMaximized(!isMaximized)}>Maximize</button>
          {onClose && <button type="button" onClick={onClose}>Close</button>}
        </header>
      )}
      {children}
    </aside>
  );
}
