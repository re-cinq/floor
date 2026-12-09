import { useId, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import ExternalLink from "./ExternalLink";
import styles from "./markdown-value.module.css";
import withoutHtmlComments from "./without-html-comments";

const VIEWS = ["Rendered", "Raw"] as const;
type View = (typeof VIEWS)[number];

const markdownComponents: Components = {
  img: ({ alt }) => <>{alt}</>,
  // The element is named "a"; react-markdown always gives it a string href.
  // eslint-disable-next-line id-length
  a: ({ href, children }) => <ExternalLink url={String(href)}>{children}</ExternalLink>,
};

/** A markdown value shown rendered, or as the exact text when Raw is chosen. */
export default function MarkdownValue({ value }: { value: string }) {
  const [view, setView] = useState<View>("Rendered");
  const groupName = useId();

  return (
    <div className={styles.markdownValue}>
      <div role="radiogroup" aria-label="View as" className={styles.viewSwitch}>
        {VIEWS.map((option) => (
          <label key={option}>
            <input type="radio" name={groupName} value={option} checked={view === option} onChange={() => setView(option)} />
            {option}
          </label>
        ))}
      </div>
      {view === "Raw" ? <pre className={styles.raw}>{value}</pre> : <div className={styles.prose}><Markdown remarkPlugins={[remarkGfm, withoutHtmlComments]} components={markdownComponents}>{value}</Markdown></div>}
    </div>
  );
}
