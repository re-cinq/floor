/** The value itself when it is exactly an http(s) URL, so it is safe to render as a link; any whitespace means text that only starts with one, which the URL parser would quietly swallow. */
export function externalUrlOf(value: string): string | undefined {
  const isWebUrl = URL.canParse(value) && /^https?:\/\//i.test(value) && !/\s/.test(value);

  return isWebUrl ? value : undefined;
}
