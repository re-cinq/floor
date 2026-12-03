import { screen, within } from "@testing-library/react";
import type { NodeView } from "@protocol";

export function nodeView(overrides: Partial<NodeView> & Pick<NodeView, "id">): NodeView {
  return { outcomes: [], needs: [], produces: [], events: { startedBy: [], answeredBy: [], raises: [] }, ...overrides };
}

export function listedEntries(panel: string, list: string): (string | null)[] {
  const listItems = within(within(screen.getByRole("tabpanel", { name: panel })).getByRole("list", { name: list })).getAllByRole("listitem");

  return listItems.map((listItem) => listItem.textContent);
}
