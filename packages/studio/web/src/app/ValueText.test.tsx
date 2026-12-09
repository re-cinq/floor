// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ValueText from "./ValueText";

describe("ValueText", () => {
  it("renders the heading as h1 and the html as text, with no img or script element, for a markdown value holding html", () => {
    const value = "# Notes\n\n<img src=x onerror=alert(1)><script>alert(1)</script>";

    const { container } = render(<ValueText value={value} />);

    expect({
      heading: screen.getByRole("heading", { level: 1 }).textContent,
      elements: container.querySelectorAll("img, script").length,
      htmlShownAsText: container.textContent.includes("<img src=x onerror=alert(1)>"),
    }).toEqual({ heading: "Notes", elements: 0, htmlShownAsText: true });
  });

  it("renders the heading and no img element for a markdown value holding an image", () => {
    const value = "# Tides\n\n![tide chart](https://example.com/t.png)";

    const { container } = render(<ValueText value={value} />);

    expect({
      heading: screen.getByRole("heading", { level: 1 }).textContent,
      images: container.querySelectorAll("img").length,
    }).toEqual({ heading: "Tides", images: 0 });
  });

  it("renders the link to a new tab with the new-tab icon and notice, for a markdown value holding a link", () => {
    const value = "# Links\n\nSee [the tide table](https://example.com/tides).";

    const { container } = render(<ValueText value={value} />);
    const link = screen.getByRole("link");

    expect({
      href: link.getAttribute("href"),
      target: link.getAttribute("target"),
      rel: link.getAttribute("rel"),
      text: link.textContent,
      iconPath: link.querySelector("svg path")?.getAttribute("d"),
      linkCount: container.querySelectorAll("a").length,
    }).toEqual({
      href: "https://example.com/tides",
      target: "_blank",
      rel: "noopener noreferrer",
      text: "the tide table (opens in a new tab)",
      iconPath: "M14 4h6v6",
      linkCount: 1,
    });
  });

  it("renders no link with a javascript: href for a markdown value holding a javascript: link", () => {
    const value = "# Links\n\n[click me](javascript:alert(1))";

    const { container } = render(<ValueText value={value} />);
    const hrefs = [...container.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href") ?? "");

    expect({ hrefs: hrefs.filter((href) => href.startsWith("javascript:")) }).toEqual({ hrefs: [] });
  });

  it("renders the table rows Item/Price and Tide table/4, for a markdown value holding a table", () => {
    const value = "# Prices\n\n| Item | Price |\n| --- | --- |\n| Tide table | 4 |";

    render(<ValueText value={value} />);
    const rows = screen.queryAllByRole("row").map((row) =>
      within(row)
        .queryAllByRole(row.querySelector("th") ? "columnheader" : "cell")
        .map((cell) => cell.textContent),
    );

    expect(rows).toEqual([
      ["Item", "Price"],
      ["Tide table", "4"],
    ]);
  });

  it("renders the text and no View as choice, for a plain one-line value", () => {
    const { container } = render(<ValueText value="tides" />);

    expect({
      text: container.textContent,
      viewChoice: screen.queryByRole("radiogroup"),
    }).toEqual({ text: "tides", viewChoice: null });
  });

  it("offers Rendered and Raw, and shows the exact text with no heading after choosing Raw, for a markdown value", async () => {
    const value = "# Release notes\n\n- Fix the tide table";

    const { container } = render(<ValueText value={value} />);
    const view = screen.getByRole("radiogroup", { name: "View as" });
    const options = { radios: within(view).getAllByRole("radio").length, labels: view.textContent };
    await userEvent.click(within(view).getByRole("radio", { name: "Raw" }));

    expect({
      options,
      heading: screen.queryByRole("heading"),
      raw: container.querySelector("pre")?.textContent,
    }).toEqual({ options: { radios: 2, labels: "RenderedRaw" }, heading: null, raw: value });
  });

  it("hides the html comment in Rendered and shows it in Raw, for a markdown value holding a comment", async () => {
    const value = "# Notes\n\n<!-- Fill in the owner -->\n\nOwner: unconfirmed";

    const { container } = render(<ValueText value={value} />);
    const rendered = container.textContent;
    await userEvent.click(screen.getByRole("radio", { name: "Raw" }));

    expect({
      showsOwner: rendered.includes("Owner: unconfirmed"),
      showsComment: rendered.includes("Fill in the owner"),
      raw: container.querySelector("pre")?.textContent,
    }).toEqual({ showsOwner: true, showsComment: false, raw: value });
  });
});
