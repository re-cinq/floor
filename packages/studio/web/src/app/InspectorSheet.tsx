import { useState, type ReactNode } from "react";
import styles from "./line.module.css";

/** The bottom sheet every inspector sits in: its title with the Maximize toggle and, when the page allows it, Close, over the inspector's own content. */
export default function InspectorSheet({ label, heading, title, onClose, children }: { label: string; heading: string; title?: ReactNode; onClose?: () => void; children: ReactNode }) {
  const [isMaximized, setIsMaximized] = useState(false);

  return (
    <aside className={styles.inspector} aria-label={label} data-maximized={isMaximized ? "" : undefined}>
      <h2>{heading}</h2>
      {title && (
        <header>
          <div>{title}</div>
          <button type="button" aria-pressed={isMaximized} onClick={() => setIsMaximized(!isMaximized)}>Maximize</button>
          {onClose && <button type="button" onClick={onClose}>Close</button>}
        </header>
      )}
      {children}
    </aside>
  );
}
