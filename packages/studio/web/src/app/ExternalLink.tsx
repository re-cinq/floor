import styles from "./screens.module.css";
import { ExternalIcon } from "./icons";
import { externalUrlOf } from "./external-url";

/** A web URL as a link that opens in a new tab, announced as such to screen readers. */
export default function ExternalLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={styles.externalLink}>
      {url}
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

/** A value as plain text, or as an external link when it is a web URL. */
export function ValueText({ value }: { value: string }) {
  const url = externalUrlOf(value);

  return url ? <ExternalLink url={url} /> : <>{value}</>;
}
