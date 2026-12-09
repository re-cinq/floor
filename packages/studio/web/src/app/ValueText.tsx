import ExternalLink from "./ExternalLink";
import { externalUrlOf } from "./external-url";
import { looksLikeMarkdown } from "./looks-like-markdown";
import MarkdownValue from "./MarkdownValue";

/** A value as an external link when it is a web URL, as markdown when it looks like it, else as plain text. */
export default function ValueText({ value }: { value: string }) {
  const url = externalUrlOf(value);

  if (url) return <ExternalLink url={url} />;
  if (looksLikeMarkdown(value)) return <MarkdownValue value={value} />;

  return <>{value}</>;
}
