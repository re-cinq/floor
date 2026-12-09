// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReplayInputsForm from "./ReplayInputsForm";

describe("ReplayInputsForm", () => {
  it("replays the edited topic once when Run again with these inputs is clicked twice while the first replay is pending", async () => {
    const replayed: unknown[] = [];

    const pending = (needs: Record<string, string>) => { replayed.push(needs);

 return new Promise<undefined>(() => undefined); };

    render(<ReplayInputsForm given={[{ name: "topic", kind: "value", ref: "tides" }]} listFolder={undefined} onReplay={pending} onCancel={() => undefined} />);

    await userEvent.type(screen.getByRole("textbox", { name: "topic" }), " and storms");
    await userEvent.click(screen.getByRole("button", { name: "Run again with these inputs" }));
    await userEvent.click(screen.getByRole("button", { name: "Run again with these inputs" }));

    expect(replayed).toEqual([{ topic: "tides and storms" }]);
  });
});
