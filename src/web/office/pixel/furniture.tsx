// Pixel furniture, drawn from blocks of pixels inside a PixelGroup (so all
// numbers here are art pixels). Colours are CSS variables from tokens.css,
// which is how the office turns into a night office in dark mode.
import { Px } from "./Px.js";

const C = {
  ink: "var(--px-ink)",
  deskTop: "var(--px-desk-top)",
  deskEdge: "var(--px-desk-edge)",
  deskShadow: "var(--px-desk-shadow)",
  metal: "var(--px-metal)",
  metalDark: "var(--px-metal-dark)",
  chair: "var(--px-chair)",
  chairDark: "var(--px-chair-dark)",
  chairLight: "var(--px-chair-light)",
  screenOff: "var(--px-screen-off)",
  screen: "var(--px-screen)",
  screenAlt: "var(--px-screen-alt)",
  code1: "var(--px-code-1)",
  code2: "var(--px-code-2)",
  code3: "var(--px-code-3)",
  key: "var(--px-key)",
  leaf: "var(--px-leaf)",
  leafDark: "var(--px-leaf-dark)",
  pot: "var(--px-pot)",
  potDark: "var(--px-pot-dark)",
  paper: "var(--px-paper)",
  wood: "var(--px-wood)",
  woodDark: "var(--px-wood-dark)",
  sofa: "var(--px-sofa)",
  sofaDark: "var(--px-sofa-dark)",
  sofaLight: "var(--px-sofa-light)",
  lamp: "var(--px-lamp)",
};

/** A white desk seen from above: top, front edge, legs. `w` in art pixels. */
export function DeskTop({ w }: { w: number }) {
  return (
    <g>
      <Px x={0} y={0} w={w} h={12} c={C.deskTop} />
      <Px x={0} y={0} w={w} h={1} c={C.deskEdge} />
      <Px x={0} y={12} w={w} h={4} c={C.deskEdge} />
      <Px x={0} y={16} w={w} h={1} c={C.deskShadow} />
      <Px x={2} y={16} w={2} h={4} c={C.metalDark} />
      <Px x={w - 4} y={16} w={2} h={4} c={C.metalDark} />
    </g>
  );
}

/** A monitor facing the person at the desk. Lit while they work. */
export function Monitor({ x, y, on, variant = 0 }: { x: number; y: number; on: boolean; variant?: number }) {
  const screen = on ? (variant % 2 ? C.screenAlt : C.screen) : C.screenOff;
  return (
    <g transform={`translate(${x} ${y})`} className={on ? "px-monitor on" : "px-monitor"}>
      <Px x={5} y={9} w={4} h={2} c={C.metalDark} />
      <Px x={3} y={11} w={8} h={1} c={C.metalDark} />
      <Px x={0} y={0} w={14} h={10} c={C.ink} />
      <Px x={1} y={1} w={12} h={7} c={screen} />
      {on && (
        <g className="px-code">
          <Px x={2} y={2} w={5} h={1} c={C.code1} />
          <Px x={8} y={2} w={3} h={1} c={C.code2} />
          <Px x={3} y={4} w={6} h={1} c={C.code3} />
          <Px x={2} y={6} w={4} h={1} c={C.code2} />
          <Px x={7} y={6} w={4} h={1} c={C.code1} />
        </g>
      )}
    </g>
  );
}

export function Keyboard({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={0} y={0} w={11} h={4} c={C.ink} />
      <Px x={1} y={1} w={9} h={2} c={C.key} />
      <Px x={13} y={0} w={3} h={4} c={C.ink} />
      <Px x={14} y={1} w={1} h={1} c={C.key} />
    </g>
  );
}

export function Tower({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={0} y={0} w={6} h={13} c={C.ink} />
      <Px x={1} y={1} w={4} h={11} c={C.metalDark} />
      <Px x={2} y={9} w={2} h={1} c={C.screen} className="px-led" />
    </g>
  );
}

export function SmallPlant({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={1} y={0} w={2} h={4} c={C.leaf} />
      <Px x={4} y={1} w={2} h={4} c={C.leafDark} />
      <Px x={2} y={2} w={3} h={3} c={C.leaf} />
      <Px x={0} y={3} w={2} h={2} c={C.leafDark} />
      <Px x={5} y={3} w={2} h={2} c={C.leaf} />
      <Px x={1} y={5} w={5} h={4} c={C.pot} />
      <Px x={1} y={8} w={5} h={1} c={C.potDark} />
    </g>
  );
}

export function Mug({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={0} y={0} w={4} h={4} c={C.paper} />
      <Px x={0} y={0} w={4} h={1} c={C.woodDark} />
      <Px x={4} y={1} w={1} h={2} c={C.paper} />
    </g>
  );
}

export function DeskLamp({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={1} y={0} w={5} h={3} c={C.lamp} />
      <Px x={3} y={3} w={1} h={5} c={C.metalDark} />
      <Px x={1} y={8} w={5} h={1} c={C.metalDark} />
    </g>
  );
}

export function Papers({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={0} y={1} w={6} h={7} c={C.deskShadow} />
      <Px x={1} y={0} w={6} h={7} c={C.paper} />
      <Px x={2} y={2} w={4} h={1} c={C.deskEdge} />
      <Px x={2} y={4} w={3} h={1} c={C.deskEdge} />
    </g>
  );
}

/** An office chair from behind: backrest with mesh, armrests, wheels. */
export function Chair({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={1} y={0} w={12} h={10} c={C.chairDark} />
      <Px x={2} y={1} w={10} h={8} c={C.chair} />
      <Px x={3} y={2} w={1} h={6} c={C.chairLight} />
      <Px x={6} y={2} w={1} h={6} c={C.chairLight} />
      <Px x={9} y={2} w={1} h={6} c={C.chairLight} />
      <Px x={0} y={5} w={2} h={5} c={C.chairDark} />
      <Px x={12} y={5} w={2} h={5} c={C.chairDark} />
      <Px x={6} y={10} w={2} h={2} c={C.metalDark} />
      <Px x={2} y={12} w={10} h={1} c={C.metalDark} />
      <Px x={1} y={12} w={2} h={2} c={C.ink} />
      <Px x={11} y={12} w={2} h={2} c={C.ink} />
    </g>
  );
}

/** A tall floor plant in an orange pot. */
export function FloorPlant({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={4} y={0} w={2} h={6} c={C.leaf} />
      <Px x={1} y={2} w={2} h={6} c={C.leafDark} />
      <Px x={7} y={2} w={2} h={6} c={C.leafDark} />
      <Px x={3} y={4} w={4} h={6} c={C.leaf} />
      <Px x={0} y={6} w={3} h={3} c={C.leaf} />
      <Px x={7} y={6} w={3} h={3} c={C.leaf} />
      <Px x={2} y={10} w={6} h={6} c={C.pot} />
      <Px x={1} y={10} w={8} h={2} c={C.potDark} />
    </g>
  );
}

/** A two-seat sofa seen from above, back at the top. `w` in art pixels. */
export function Sofa({ w }: { w: number }) {
  const half = Math.floor((w - 6) / 2);
  return (
    <g>
      <Px x={0} y={0} w={w} h={5} c={C.sofaDark} />
      <Px x={0} y={4} w={3} h={10} c={C.sofaDark} />
      <Px x={w - 3} y={4} w={3} h={10} c={C.sofaDark} />
      <Px x={3} y={5} w={half} h={8} c={C.sofa} />
      <Px x={3 + half} y={5} w={w - 6 - half} h={8} c={C.sofa} />
      <Px x={3 + half} y={5} w={1} h={8} c={C.sofaDark} />
      <Px x={4} y={6} w={half - 2} h={1} c={C.sofaLight} />
      <Px x={4 + half} y={6} w={w - 8 - half} h={1} c={C.sofaLight} />
      <Px x={0} y={13} w={w} h={1} c={C.sofaDark} />
    </g>
  );
}

export function RoundTable({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={2} y={0} w={8} h={1} c={C.woodDark} />
      <Px x={1} y={1} w={10} h={1} c={C.wood} />
      <Px x={0} y={2} w={12} h={6} c={C.wood} />
      <Px x={1} y={8} w={10} h={1} c={C.wood} />
      <Px x={2} y={9} w={8} h={1} c={C.woodDark} />
      <Px x={3} y={3} w={3} h={3} c={C.paper} />
      <Px x={3} y={3} w={3} h={1} c={C.woodDark} />
    </g>
  );
}

export function Bookshelf({ x, y }: { x: number; y: number }) {
  const books = ["var(--px-book-1)", "var(--px-book-2)", "var(--px-book-3)", "var(--px-book-4)"];
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={0} y={0} w={18} h={14} c={C.woodDark} />
      <Px x={1} y={1} w={16} h={5} c={C.wood} />
      <Px x={1} y={7} w={16} h={6} c={C.wood} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Px key={`a${i}`} x={2 + i * 2 + (i > 2 ? 1 : 0)} y={2} w={1} h={4} c={books[i % 4]} />
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <Px key={`b${i}`} x={3 + i * 3} y={8} w={2} h={5} c={books[(i + 2) % 4]} />
      ))}
    </g>
  );
}

export function WaterCooler({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Px x={1} y={0} w={6} h={6} c="var(--px-water)" />
      <Px x={2} y={1} w={1} h={4} c="var(--px-water-light)" />
      <Px x={0} y={6} w={8} h={10} c={C.deskTop} />
      <Px x={0} y={6} w={8} h={1} c={C.deskEdge} />
      <Px x={2} y={9} w={1} h={1} c="var(--px-book-1)" />
      <Px x={5} y={9} w={1} h={1} c="var(--px-water)" />
      <Px x={0} y={15} w={8} h={1} c={C.deskShadow} />
    </g>
  );
}

/** A window in the top wall: blue sky by day, stars at night (via tokens). */
export function Window({ x, w }: { x: number; w: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <Px x={0} y={1} w={w} h={8} c="var(--px-window-frame)" />
      <Px x={1} y={2} w={w - 2} h={6} c="var(--px-sky)" />
      <Px x={Math.floor(w / 2)} y={2} w={1} h={6} c="var(--px-window-frame)" />
      <Px x={3} y={3} w={4} h={1} c="var(--px-sky-detail)" />
      <Px x={w - 8} y={5} w={3} h={1} c="var(--px-sky-detail)" />
      <Px x={w - 5} y={3} w={1} h={1} c="var(--px-sky-detail)" />
    </g>
  );
}
