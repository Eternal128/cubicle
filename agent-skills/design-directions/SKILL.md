---
name: design-directions
description: A catalogue of 17 distinct visual directions for web pages, each with when it fits, its type, color, shape and layout, and the one move that makes it that direction. Use with frontend-design, right after the design read, to pick a direction on purpose instead of the default look, or when the task says "make it look like" a site.
---

# Design Directions

> Cubicle's edition of VoltAgent/awesome-design-md (MIT), which describes 134 public sites' design systems. Each direction is a family several of them share, as a recipe in plain CSS. `frontend-design`'s rules still hold; where a direction needs an exception, it says so.

## How to pick

1. After the design read, list two or three directions that fit the audience and the page kind. The table helps.
2. Hold each against the subject list from `design-review`. Pick the one whose type, color or signature can come from the subject's world (a depot's enamel signs, a parts wall's price tags): the one a template is least likely to produce. "Community, so playful" fits any page: it is a template's reason. Trust-first pages take the plainest. Directions 2, 4 and 5 sit close to AI defaults: pick one only when the brief gives the reason, and move off its common values (`design-review`).
3. Write it in the PR body under the design read: "Direction: <name>, because <one reason from the brief>; from the subject: <what it borrows>."
4. Take its whole recipe: type, color, shape, layout and signature together. Mixed directions are no direction.

| Page | Try |
|---|---|
| Developer tool, API, CLI | 1, 2, 3, 9 |
| SaaS or startup landing | 1, 2, 9, 10, 12 |
| Designer or studio portfolio | 6, 7, 10 |
| Developer portfolio | 1, 3, 13 |
| Writer, blog, magazine | 4, 5, 13 |
| Photography, fashion, film, product hardware | 7, 8, 15 |
| Consulting, research, finance | 6, 14, 9 |
| Consumer app, kids | 11, 12, 15 |
| Workshop, club, café, venue | 17, 13, 15 |
| Shop, travel, food | 15, 17, 11 |
| Public sector, bank, health | 14 |

## Never copy a brand

Take the recipe, never the brand: no company's name, logo, proprietary font, exact signature color or signature motif. If the task says "like Linear", find Linear's direction here, build from the recipe, and pick your own accent. Free faces stand in for proprietary ones: the ones each direction names. 
**No web fonts** (ruled out or offline): never bare `system-ui`; take the stack whose character fits the direction:

| Character | Stack |
|---|---|
| Grotesque | `"Helvetica Neue", "Nimbus Sans", Arial, sans-serif` |
| Geometric | `Avenir, Montserrat, Corbel, sans-serif` |
| Humanist | `Seravek, Ubuntu, Calibri, sans-serif` |
| Industrial | `Bahnschrift, "DIN Alternate", sans-serif` |
| Rounded | `ui-rounded, "Arial Rounded MT", sans-serif` |
| Transitional serif | `Charter, "Sitka Text", Cambria, serif` |
| Old-style serif | `"Iowan Old Style", "Palatino Linotype", serif` |
| Slab | `Rockwell, "Roboto Slab", serif` |
| Mono | `ui-monospace, Menlo, Consolas, monospace` |

The stacks follow system-fonts/modern-font-stacks (CC0-1.0).

## The directions

**1. Monochrome precision.** Seen in Vercel, v0, Uber, xAI.
Fits: developer platforms, infrastructure, technical founders. Type: one geometric sans (Geist, Inter) at 600 with tight tracking (-0.04em), plus a mono for captions and numbers. Color: near-black ink on near-white, grey ramp for text, one link blue or no accent. Shape: 6-8px, 1px hairline borders, almost no shadow. Layout: a left-aligned or split hero, then dense two-column feature blocks. Signature: everything is black and white except one functional color.

**2. Midnight product.** Seen in Linear, Superhuman, Raycast, Cursor.
Fits: software for professionals who live in the tool. Type: sans at 600 (never 700+), strongly negative tracking. Color: dark first: a cool near-black canvas, a four-step surface ladder for cards and panels, light grey text, one cool accent (blue, teal) only on the primary button, focus ring and links. Light mode uses the same ladder. Shape: 8-12px, hairline borders one step lighter than the surface. Signature: depth from the ladder, not shadows or glows.

**3. Terminal native.** Seen in PlanetScale, Ollama, OpenCode.
Fits: CLIs, databases, hacker portfolios, anything for people at a terminal. Type: one monospace, or mono for display and code with a humanist stack for long prose; a hero at display size, then weight and color for hierarchy. Color: off-white or off-black, one text color, one accent for links. Shape: square outlined boxes that share edges. Layout: one wide column like a manual page; lists marked with `*`, sections split by a row of characters. Signature: the page reads like a text file, with one thing at display scale: the command, a box-drawing diagram or the product's output. Diagrams in text, never images.

**4. Warm editorial paper.** Seen in Notion, Oura, Svelte, Claude.
Fits: writers, editorial and heritage brands. Type: a serif for headlines (Newsreader, Source Serif 4, DM Serif Display) and a quiet sans for reading. Color: warm off-white canvas, warm near-black ink, one earthy accent (burnt orange, terracotta, spruce) on links and the main action. Not the cream, brass and espresso set. Shape: 8-12px. Layout: generous vertical silence, left-aligned text, prose at 65ch. Signature: a sans lead-in or label running into a serif sentence.

**5. Broadsheet.** Seen in WIRED, Al Jazeera, The Verge, Ghost.
Fits: blogs, newsletters, magazines, writing portfolios with many pieces. Type: a tall high-contrast serif for headlines, a text serif or humanist sans for body, a small sans for bylines and dates. Color: paper white and black; one ink-blue link color, or one signal color for "new". Shape: square. Layout: a strict multi-column story grid, one lead story larger than the rest, column rules between stories. Signature: density, like a printed front page.

**6. Report cover.** Seen in McKinsey, Stripe, Mercury.
Fits: consulting, research, finance, serious B2B. Type: oversized headlines (4-4.5rem) at weight 300; the thin weight at big scale is the move. Color: white, near-black ink, a deep navy for anchor bands and the footer, one electric accent for actions. Shape: 0-4px. Layout: big headline alone on the first screen, then full-width navy bands between white ones. Signature: huge but light type.

**7. Fashion austerity.** Seen in Saint Laurent, Bugatti, Nike's chrome.
Fits: fashion, photography, architecture, art. Needs real photographs. Type: one neo-grotesque sans, mostly small (14px) uppercase with wide tracking; the photos are the display type. Color: two colors only, black and white (pure values allowed here). Shape: square. Fields are one underline; buttons are flat black rectangles. Layout: one tall image per screen, then three-across grids on a soft grey tile. Signature: withholding. No accent, no shadow, no rounded corner.

**8. Cinematic dark.** Seen in Runway, Tesla, SpaceX, Lamborghini.
Fits: film, cars, hardware, events, anything with strong footage. Needs real images or video. Type: one sans, display line-height 1.0, tight; nav labels uppercase and tracked. Color: black or near-black, white type, one accent only on the main action. Shape: 0px, or pills for the one action. Layout: full-viewport image sections, the product name over each, short copy. Signature: footage is the page.

**9. Ruled spec sheet.** Seen in Mixpanel, Retool, Tailwind CSS, GitHub.
Fits: analytics, internal tools, technical B2B. Type: light (300) headlines up to 4.5rem, small grey body, mono for labels and numbers. Color: off-white or warm charcoal, one action color. Shape: square cells; only controls are round. Layout: the page is divided by 1px rules into columns and cells, like a spec sheet. Every line separates content, so this is not the decorative grid `frontend-design` bans. Signature: structure is drawn, not filled.

**10. Soft atmosphere.** Seen in ElevenLabs, Gemini, Sketch.
Fits: AI products, audio, creative tools, gentle consumer brands. Type: a light display (300) in serif or sans, never bold; body with slight positive tracking. Color: off-white, warm near-black ink, and blurred pastel orbs (two or three of mint, peach, sky, sand) as the only color. The action is an ink pill. Shape: pills and 16-24px cards. Signature: color as weather behind a real visual, never in place of one.

**11. Playful blocks.** Seen in Clay, Figma, Zapier, Airtable.
Fits: consumer and community products, education, kids, creative tools. Type: a chunky display sans (Bricolage Grotesque, Outfit) at 500-700. Color: a cream canvas, dark ink, one action color, plus a set of four or five saturated surface colors that cycle across feature cards, never the same twice in a row. Buttons and links keep the action color. Shape: 16-24px. Signature: each card is a solid block of color with one big idea.

**12. Bold friendly money.** Seen in Wise, PayPal, Ramp, Cash App.
Fits: fintech, consumer apps, pricing-led products. Type: a heavy display sans at 800-900, huge, tight. Color: a pale sage or stone canvas, white cards, near-black ink, one bright primary (green, cobalt, under 80% saturation) for every main action. Shape: 24px cards, pill buttons. Signature: weight: the headline is the loudest thing.

**13. Memo on tinted paper.** Seen in Basecamp, GitBook, Todoist.
Fits: opinionated small companies, indie products, personal sites. Type: one plain sans, body-sized headlines barely larger than text (an exception to `frontend-design`'s scale). Color: one near-white tint for the whole page (mint, lilac, peach or sky, above 97% lightness), black ink, a yellow marker highlight under the words that matter. Shape: pills for buttons, nothing else rounded. Layout: one column of plain sentences, like a letter. Signature: refusing to be fussy.

**14. Enterprise trust.** Seen in IBM, SAP, Snowflake, Chase.
Fits: public sector, banks, health, insurance, anything where trust beats style. Type: IBM Plex Sans or Inter, a clear scale, weights 400 and 600. Color: white and cool grey bands, one structured blue for actions and links, semantic colors only for status. Shape: 0-4px. Layout: a strict 12-column grid, plain section headings, dense but ordered. Signature: nothing surprising, on purpose.

**15. Photo-first marketplace.** Seen in Airbnb, Pinterest, Apple.
Fits: shops, travel, food, places with good photographs. Type: one friendly sans, medium weights. Color: white, soft grey surfaces, one warm accent for the main action. Shape: 12-20px on images and cards. Layout: image grids, short captions under images, never text over them. Signature: generous white around big photographs.

**16. Retro web.** Seen in Dell 1996, Nintendo 2001.
Fits: only when the task asks for nostalgia, a game or a knowing joke. Type: Arial Black titles over Times body, or beveled chrome labels. Color: flat web-safe blocks. Shape: table frames, bevels, square. Signature: period-accurate on purpose. Keep the contrast, keyboard and screen-reader rules anyway.

**17. Place sign.** Seen in transit signs, enamel street plates, workshop boards.
Fits: places people walk into: workshops, clubs, cafés, markets, venues. Type: an industrial or condensed sans (Archivo, Barlow Condensed, or the Industrial stack) at 700-800, large for days, times and places. Color: two or three flat colors taken from the place (enamel blue and white, safety yellow and black, the door's paint) at sign contrast. Shape: square, or the object's own shape. Layout: what someone needs at the door, first: when, where, what to bring. Signature: one object from the place drawn in CSS at display size: the opening-times board, a price tag, a ticket.

## Done when

The PR body names the direction and why, every font used and what it stands in for, and any rule from `frontend-design` the direction overrides (pure black in 7, block colors in 11, body-sized headlines in 13).
