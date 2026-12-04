import { render, waitFor } from "@testing-library/react";
import { expect } from "vitest";

// The layout runs asynchronously; its cold start under a parallel test run outlasts waitFor's default 1000 ms.
export const LAYOUT_WAIT = { timeout: 5000 };

export async function renderGraph(ui: React.ReactElement) {
  const rendered = render(ui);
  await waitFor(() => expect(rendered.container.querySelector("[data-node]")).not.toBeNull(), LAYOUT_WAIT);

  return rendered;
}

export const nodeEl = (container: HTMLElement, id: string) => container.querySelector(`[data-node="${id}"]`) as HTMLElement;
export const edgeEl = (container: HTMLElement, key: string) => container.querySelector(`[data-edge="${key}"]`) as HTMLElement;
export const labelOf = (container: HTMLElement, key: string) => container.querySelector(`[data-edge-label="${key}"]`)?.textContent ?? "";
