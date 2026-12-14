# @re-cinq/floor-graph

A React view of an assembly line as a graph: layout, pan and zoom, nodes and edges. The layout is a metro map: the main path snakes through bands sized to the box, the other stations sit in a side row under it, and every edge is routed on a 12 px grid at right angles around stations, labels and marker titles. The package ships compiled JS and its CSS modules, so use it from a bundler such as Vite.

```
npm install @re-cinq/floor-graph
```

```tsx
import { RunGraphView, type AssemblyLineDefinition } from "@re-cinq/floor-graph";

<RunGraphView definition={definition} />;
```

## Without React

`@re-cinq/floor-graph/svg` exports `lineSvgOf(definition, { width?, height? }, { colorScheme? })`, which resolves to the line as a standalone SVG string, and the `AssemblyLineDefinition` types. It draws what the view draws and imports no React, so React and react-dom are optional peers.

`@re-cinq/floor-graph/graph-theme.css` holds the tokens the graph's stylesheet reads, light and dark, the look Studio shows. `colorScheme: "dark"` selects the dark block. Import it before your own theme. Every SVG embeds it with `run-graph.module.css`. `@re-cinq/floor-graph/graph-fonts.css` holds IBM Plex Sans, so import it with `graph-theme.css`. Every SVG embeds weights 400 to 700 of it, so it renders in Studio's font in any viewer.

## Controls

The controls hold zoom, fit and two toggles. The `mainPathOnly` and `compactStops` props set where each toggle starts.

- "Main path" fades every station and edge off the path from the entry along `success`, or along the first `always` when nothing succeeds.
- "Compact stops" draws a station with one edge in and one `always` edge out as a stop on the track, unless it is the entry or is started from outside.

## Long lines

With `fit="width"` the line is cut into the fewest bands that still read at scale 0.8 in the canvas's width (the width rounded down to 40 px, so a resize lays it out again only past a step), and the canvas is as tall as the drawing (a width too narrow for any cut to read at 0.8 gets the most bands, which pans sideways least); the page caps the height, for example with a `max-height` on the element holding the view, and the viewport fits the drawing into what is left. With the default, `fit="box"`, the view measures its canvas and cuts the line into the number of bands whose drawing is closest in shape to the box, so a wide box gets one or two long bands and a tall one many short ones. A box that changes shape lays the line out again, in steps of a quarter of a doubling of its width over its height so a small resize does not. Where the canvas cannot be measured (on the server, without `ResizeObserver`), the line is drawn as one band. Band 1 runs west to east, band 2 east to west, and so on, joined by a straight drop, save a drop that leaves a compact stop, which goes round the stop's title. A station off the main path sits in a side row under one of the bands, near its main-path neighbours along the row; the router picks the band (below). The gaps fit the labels. The view a graph opens with never goes below scale 0.8: a bigger drawing starts at the box's edge and pans. The Fit control (or the `0` key) shows the whole drawing instead, however small that makes it, until the person moves the view.

Lines meet a card at any point of its border, the middle preferred, and keep 24 px apart, save two lines that merge into one port of a station whose borders have no room. A line to or from an undeclared station ends at a stub. A self line is a loop with room for its label. A compact stop is met at its circle. There are no exit dots: lines into the exit run to it. Cards are sized in multiples of 24 px, so their sides land on the grid. The router tries several placements of the side rows and keeps the one with the fewest unlabelled lines, lines through cards, crossings, useless turns and bent main hops, then the shortest wire. A second routing pass tries each crossing line again, and its drawing is kept only when it ranks better than the first. When the layout refuses a line it cannot draw, the view draws nothing.

## Selection and keyboard

`onSelectLine(key)` and `selectedLineKey` select an edge by its `from|to|event` key (`edgeKeyOf`).

On a focused station, Down and Up choose one of its outgoing edges, which is drawn bold. Right moves to the station that edge leads to, Left goes back along an incoming edge, and Enter selects.

## When the definition changes

New stations and edges flash for 1.2 s (`diffLayouts` against the last layout, and the first draw flashes nothing). Moved edges slide to their new route, and a station that moves slides to its new place over 400 ms. Motion is off under `prefers-reduced-motion`. Until the new layout resolves, the view keeps drawing the old one with the stations it was made for.

## Overlaying an assembly run

Pass `run={{ visits }}` to overlay one assembly run. A `Visit` is `nodeId`, `iteration`, `outcome?` and `open`.

- An edge the run did not take fades to 30% (`takenLinesOf`, lore's first-match rule).
- An edge taken more than once shows ×N beside its label, and the layout reserves room for it.
- An unvisited station fades to 40%.
- A visited card's border takes the colour of its last closed outcome. Its subtitle counts visits above one (`agent · 2 visits`). While a visit is open the subtitle adds ` · open` and the border's dashes march round it. `waiting={{ id: label }}` makes an open visit there read as that label, with a solid border.

With a run, `show` defaults to `"visited"`. The layout then draws only the entry, the visited stations, the edges the run took and the stations they reach (`visitedPartOf`), so the graph stays small. A "Whole line" toggle brings in the rest, faded, and `show="all"` starts there. A station removed by an edit, or hidden by turning "Whole line" off, fades out over 300 ms.

## Origin

The package started as a copy of re-cinq/lore-security `apps/web-ui/src` at commit 4598c19791154a2ae6afffa65e8b26c0825140b6, with everything about a run stripped. The layout is no longer lore's.
