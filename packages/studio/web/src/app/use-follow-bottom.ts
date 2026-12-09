import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const BOTTOM_TOLERANCE = 4;

/** Keeps the nearest tab panel scrolled to its bottom as rows arrive, unless the reader scrolled up. */
export function useFollowBottom(transcript: RefObject<HTMLElement | null>, rowCount: number) {
  const wasAtBottom = useRef(false);

  useLayoutEffect(() => {
    const panel = scrollingPanel(transcript);
    if (!panel) return;

    if (wasAtBottom.current) panel.scrollTop = panel.scrollHeight;
    wasAtBottom.current = isAtBottom(panel);
  }, [transcript, rowCount]);

  useEffect(() => {
    const panel = scrollingPanel(transcript);
    if (!panel) return;

    const trackReader = () => {
      wasAtBottom.current = isAtBottom(panel);
    };

    panel.addEventListener("scroll", trackReader);

    return () => panel.removeEventListener("scroll", trackReader);
  }, [transcript]);
}

function scrollingPanel(transcript: RefObject<HTMLElement | null>) {
  return transcript.current?.closest<HTMLElement>('[role="tabpanel"]') ?? null;
}

function isAtBottom(panel: HTMLElement) {
  return panel.scrollTop + panel.clientHeight >= panel.scrollHeight - BOTTOM_TOLERANCE;
}
