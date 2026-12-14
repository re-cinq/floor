---
title: How floor-pipeline svg draws a line
description: What the svg command reads, why its drawing looks like Studio's graph view, how its sizes and color schemes work, and when it fails.
wordBudget: 310
sidebar:
  order: 7
---

`floor-pipeline svg` draws one assembly line as a standalone SVG file. The options are in [the command reference](/floor/reference/cli/).

## It reads one line file and nothing else

It takes one pipeline or collection line file. It needs no floor and no token, and it lints nothing, so run `lint` for the checks. `${NAME}` is drawn as written. A station the file does not declare (one the host ships) is a marker. Station descriptions, fan-out and a node's own start event are carried as Studio's view carries them.

## It draws what Studio draws, in one style

The layout is `layoutMetro`, Studio's graph layout, with Studio's card sizes. Elements and class names come from pure modules the React view shares, and a parity test compares the two. The style is `graph-theme.css` (the tokens, light and dark, in the look of the lore family that Studio shows) and `run-graph.module.css`, both embedded in a `<style>`. IBM Plex Sans in weights 400 to 700 is embedded as woff2, about 125 KB per file, and a background rect in `--bg` fills the drawing, so any viewer renders it the same. Changing those files changes Studio and every SVG drawn after.

## Width, height or both set the shape

- `--width 1200`: the layout cuts its bands to read in that width, and the height follows the drawing.
- `--height 400`: the default layout is scaled to that height, and the width follows.
- `--width 1200 --height 400`: the layout aims at that shape, and `preserveAspectRatio="xMidYMid meet"` centres the drawing in exactly that box.

## Light and dark are two files

`--color-scheme dark` sets `data-color-scheme="dark"` on the root, which selects the dark tokens. `light` is the default. Show both in a README:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="line-dark.svg">
  <img src="line.svg" alt="The assembly line">
</picture>
```

## Exit codes say who was wrong

| Code | When |
| --- | --- |
| `2` | The call is incomplete: no file, no `--out`, no size, or two files. It prints the usage |
| `1` | A flag value is invalid, the file cannot be read or is refused, it holds no line or the line has no entry or exit, or the write fails. It prints the reason |

A refused file writes nothing, and an existing `--out` stays as it was.

## From code

```ts
import { lineSvgOf } from "@re-cinq/floor-graph/svg";

const svg = await lineSvgOf(definition, { width: 1200 }, { colorScheme: "dark" });
```

It resolves to the SVG text. No React is needed.
