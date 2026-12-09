const markdownSignals = [
  /^#{1,6} /m,
  /^(?:[-*]|\d+\.) /m,
  /^```/m,
  /\[[^\]]+\]\([^)]+\)/,
];

/** Whether a value reads as markdown rather than plain text. */
export function looksLikeMarkdown(text: string): boolean {
  return markdownSignals.some((signal) => signal.test(text));
}
