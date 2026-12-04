/** The value itself when it is exactly an http(s) URL, so it is safe to render as a link. */
export function externalUrlOf(value: string): string | undefined {
  const isWebUrl = URL.canParse(value) && /^https?:\/\//i.test(value) && value === value.trim();

  return isWebUrl ? value : undefined;
}
