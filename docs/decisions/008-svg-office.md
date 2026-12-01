# 008: An SVG office, no game engine

**Status:** Accepted

## Context
The office view is the product's face. It has to look good, stay crisp at any size, follow the light and dark themes, and stay light.

## Decision
The floor plan is React-rendered SVG. Layout is a pure function (`office/layout.ts`) from team size to positions. Colours come from CSS variables, and motion is CSS.

## Why not a canvas or game engine
SVG is accessible (real elements with labels), themeable with CSS, testable as pure geometry, and adds no dependencies.
