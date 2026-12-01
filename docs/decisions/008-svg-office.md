# 008: A pixel-art office, drawn in SVG, with no game engine

**Status:** Accepted (revised: pixel art and walking people replaced the first flat floor plan)

## Context
The office view is the product's face. It should feel alive and fun, like a cozy pixel-art office, while staying crisp at any size, following the light and dark themes, staying light, and staying testable.

## Decision
- **Pixel art as SVG.** People are 12×17 sprites written as text grids (one character per pixel) and drawn as SVG rects, with same-colour runs merged. Furniture is built from pixel blocks. One art pixel is 3 office units, positions snap to that grid, and `shape-rendering: crispEdges` keeps edges sharp.
- **Colours are CSS variables**, so the same art becomes a night office in dark mode (dim carpet, starry windows, glowing monitors).
- **Geometry is pure.** `office/layout.ts` places rooms and desks from the team size; `office/paths.ts` defines where people can stand and routes walks along aisles and one corridor, so nobody walks through a wall.
- **Walking is event-driven.** `office/choreography.ts` compares each state change and emits errands: the lead walks to the whiteboard to write up tasks and to a worker's desk to hand one over, a worker carries a PR to the review table, free workers rest on the sofa. `office/People.tsx` only animates people along routes.

## Why not a canvas or game engine
SVG keeps real, clickable, labelled elements, themes with CSS, and adds no dependencies. Layout, routes, choreography and sprites are all unit-tested without a browser, including a test that every walk between every pair of places stays out of every other room.

## Consequences
New furniture or a new room means adding pixel blocks and, if people walk there, a spot in `paths.ts`. The wall-crossing test catches mistakes.
