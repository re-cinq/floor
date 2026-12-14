import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

function readSource(file: string): string {
  return readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), "utf8");
}

function variablesDefinedInRule(css: string, selector: string): string[] {
  const names: string[] = [];

  postcss.parse(css).walkRules(selector, (rule) => {
    rule.walkDecls(/^--/, (decl) => {
      names.push(decl.prop);
    });
  });

  return names;
}

function declarationValue(css: string, selector: string, prop: string): string | undefined {
  let value: string | undefined;

  postcss.parse(css).walkRules(selector, (rule) => {
    rule.walkDecls(prop, (decl) => {
      value = decl.value;
    });
  });

  return value;
}

function variablesRead(css: string): string[] {
  return [...css.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]).filter((name) => name !== "--family");
}

describe("graph-theme.css", () => {
  it("defines in :root every custom property run-graph.module.css reads", () => {
    const defined = new Set(variablesDefinedInRule(readSource("graph-theme.css"), ":root"));
    const missing = [...new Set(variablesRead(readSource("run-graph.module.css")))]
      .filter((name) => !defined.has(name))
      .sort();

    expect(missing).toEqual([]);
  });

  it("is not redefined in Studio's :root or dark blocks", () => {
    const studioCss = readSource("../../studio/web/src/theme/theme.css");
    const studioDefined = new Set([
      ...variablesDefinedInRule(studioCss, ":root"),
      ...variablesDefinedInRule(studioCss, '[data-color-scheme="dark"]'),
    ]);
    const definedTwice = variablesDefinedInRule(readSource("graph-theme.css"), ":root")
      .filter((name) => studioDefined.has(name))
      .sort();

    expect(definedTwice).toEqual([]);
  });

  it("is not redefined in Studio's three lore-family blocks", () => {
    const studioCss = readSource("../../studio/web/src/theme/theme.css");
    const loreDefined = new Set([
      ...variablesDefinedInRule(studioCss, '[data-theme-family="lore"]'),
      ...variablesDefinedInRule(studioCss, '[data-theme-family="lore"][data-color-scheme="light"]'),
      ...variablesDefinedInRule(studioCss, '[data-theme-family="lore"][data-color-scheme="dark"]'),
    ]);
    const graphCss = readSource("graph-theme.css");
    const graphDefined = new Set([
      ...variablesDefinedInRule(graphCss, ":root"),
      ...variablesDefinedInRule(graphCss, '[data-color-scheme="dark"]'),
    ]);
    const definedInLore = [...graphDefined].filter((name) => loreDefined.has(name)).sort();

    expect(definedInLore).toEqual([]);
  });
});

describe("run-graph.module.css", () => {
  it("sets font-family var(--font-ui) on .svg so a standalone drawing names its own font", () => {
    expect(declarationValue(readSource("run-graph.module.css"), ".svg", "font-family")).toEqual("var(--font-ui)");
  });

  it("sets fill var(--bg) on .drawingBackground so a standalone drawing sits on Studio's page background", () => {
    expect(declarationValue(readSource("run-graph.module.css"), ".drawingBackground", "fill")).toEqual("var(--bg)");
  });

  it("has no selector naming a theme family so it draws the same wherever it is used", () => {
    const gatedSelectors: string[] = [];

    postcss.parse(readSource("run-graph.module.css")).walkRules((rule) => {
      if (rule.selector.includes("data-theme-family")) gatedSelectors.push(rule.selector);
    });

    expect(gatedSelectors).toEqual([]);
  });
});
