import type { ReactNode } from "react";
import styles from "./screens.module.css";
import { ExternalIcon } from "./icons";

/** A web URL as a link that opens in a new tab, announced as such to screen readers. */
export default function ExternalLink({ url, children = url }: { url: string; children?: ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={styles.externalLink}>
      {children}
      <ExternalIcon />
      {" "}
      <span className={styles.visuallyHidden}>(opens in a new tab)</span>
    </a>
  );
}

/** An icon-only link that opens a web URL in a new tab, named for screen readers after what it opens. */
export function OpenLink({ url, label }: { url: string; label: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title={`Open ${label} in a new tab`}>
      <ExternalIcon />
      <span className={styles.visuallyHidden}>Open {label} (opens in a new tab)</span>
    </a>
  );
}
