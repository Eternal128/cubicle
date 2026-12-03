// The rooms on the floor plan: floors, glass walls with doorways, a name
// plate in each, and what's in them. The lead's office and the lounge on the
// left; the engineering floor in the middle; a room per checker (hired or
// not); and your desk, where finished work and questions wait for you.
import { memo, type ReactNode } from "react";
import { checker } from "../../shared/checkers.js";
import type { Task } from "../../shared/types.js";
import type { CheckRoom, Door, OfficeLayout, Prop, Rect, Room } from "./layout.js";
import { Bookshelf, FloorPlant, RoundTable, Sofa, WaterCooler } from "./pixel/furniture.js";
import { P, PixelGroup, Px } from "./pixel/Px.js";
import { DeskSet } from "./Workstation.js";

const INK = "var(--px-ink)";
const T = 6; // wall thickness

/** A lab bench with three beakers. */
function LabBench() {
  return (
    <g>
      <Px x={1} y={4} w={2} h={3} c="var(--px-water)" />
      <Px x={1} y={2} w={2} h={2} c="var(--px-desk-edge)" />
      <Px x={5} y={3} w={2} h={4} c="var(--px-leaf)" />
      <Px x={5} y={1} w={2} h={2} c="var(--px-desk-edge)" />
      <Px x={9} y={5} w={2} h={2} c="var(--px-book-1)" />
      <Px x={9} y={3} w={2} h={2} c="var(--px-desk-edge)" />
      <Px x={0} y={7} w={12} h={3} c="var(--px-desk-top)" />
      <Px x={0} y={10} w={12} h={1} c="var(--px-desk-edge)" />
      <Px x={1} y={11} w={1} h={3} c="var(--px-metal-dark)" />
      <Px x={10} y={11} w={1} h={3} c="var(--px-metal-dark)" />
    </g>
  );
}

/** A safe with a dial and a handle. */
function Safe() {
  return (
    <g>
      <Px x={0} y={2} w={11} h={12} c="var(--px-metal-dark)" />
      <Px x={1} y={3} w={9} h={10} c="var(--px-metal)" />
      <Px x={3} y={5} w={4} h={4} c="var(--px-metal-dark)" />
      <Px x={4} y={6} w={2} h={2} c="var(--px-lamp)" />
      <Px x={8} y={6} w={1} h={3} c="var(--px-metal-dark)" />
      <Px x={1} y={14} w={2} h={1} c={INK} />
      <Px x={8} y={14} w={2} h={1} c={INK} />
    </g>
  );
}

/** An eye chart on a stand: rows of letters, smaller each line. */
function EyeChart() {
  return (
    <g>
      <Px x={1} y={0} w={10} h={12} c="var(--px-metal-dark)" />
      <Px x={2} y={1} w={8} h={10} c="var(--px-paper)" />
      <Px x={5} y={2} w={2} h={2} c={INK} />
      <Px x={4} y={5} w={1} h={1} c={INK} />
      <Px x={7} y={5} w={1} h={1} c={INK} />
      <Px x={3} y={7} w={1} h={1} c={INK} />
      <Px x={5} y={7} w={1} h={1} c={INK} />
      <Px x={8} y={7} w={1} h={1} c={INK} />
      <Px x={3} y={9} w={6} h={1} c="var(--px-book-1)" />
      <Px x={5} y={12} w={2} h={3} c="var(--px-metal-dark)" />
    </g>
  );
}

/** A server rack with blinking lights. */
function ServerRack() {
  return (
    <g>
      <Px x={0} y={0} w={10} h={15} c={INK} />
      <Px x={1} y={1} w={8} h={13} c="var(--px-screen-off)" />
      {[2, 5, 8, 11].map((y) => (
        <g key={y}>
          <Px x={2} y={y} w={4} h={1} c="var(--px-metal)" />
          <Px x={7} y={y} w={1} h={1} c="var(--px-leaf)" className="led" />
        </g>
      ))}
    </g>
  );
}

/** A small bookcase and a stack of printed diffs. */
function Books() {
  const books = ["var(--px-book-1)", "var(--px-book-2)", "var(--px-book-3)", "var(--px-book-4)"];
  return (
    <g>
      <Px x={0} y={2} w={9} h={12} c="var(--px-wood-dark)" />
      <Px x={1} y={3} w={7} h={5} c="var(--px-wood)" />
      <Px x={1} y={9} w={7} h={4} c="var(--px-wood)" />
      {[0, 1, 2].map((i) => (
        <Px key={`t${i}`} x={2 + i * 2} y={4} w={1} h={4} c={books[i]!} />
      ))}
      {[0, 1].map((i) => (
        <Px key={`b${i}`} x={2 + i * 3} y={10} w={2} h={3} c={books[i + 2]!} />
      ))}
      <Px x={10} y={10} w={3} h={4} c="var(--px-paper)" />
      <Px x={10} y={11} w={3} h={1} c="var(--px-desk-edge)" />
      <Px x={10} y={13} w={3} h={1} c="var(--px-desk-edge)" />
    </g>
  );
}


/** A room's floor and walls, with a gap for each door. The server room's walls are solid; the rest are glass. */
function Shell({ room, top }: { room: Room; top: number }) {
  const { x, y, w, h } = room.rect;
  const solid = room.floor === "server";
  const fill = room.floor === "carpet" ? "url(#px-carpet)" : room.floor === "wood" ? "url(#px-wood)" : `var(--px-room-${room.kind})`;
  const wall = (wx: number, wy: number, ww: number, wh: number, key: string) =>
    ww > 0 && wh > 0 ? <rect key={key} x={wx} y={wy} width={ww} height={wh} className={solid ? "wall-solid" : "wall-glass"} /> : null;
  const sides: [Door["side"], number, number, number, number][] = [
    ["top", x, y, w, T],
    ["bottom", x, y + h - T, w, T],
    ["left", x, y, T, h],
    ["right", x + w - T, y, T, h],
  ];
  return (
    <g className={`room room-${room.kind}`}>
      <rect x={x} y={y} width={w} height={h} fill={fill} />
      {(room.floor === "tile" || room.floor === "server") && <rect x={x} y={y} width={w} height={h} fill={room.floor === "server" ? "url(#px-plate)" : "url(#px-grid)"} />}
      {sides.flatMap(([side, sx, sy, sw, sh]) => {
        if (side === "top" && y <= top) return []; // the building's wall is already there
        const gaps = room.doors.filter((d) => d.side === side).sort((a, b) => a.from - b.from);
        const along = side === "top" || side === "bottom";
        const start = along ? sx : sy;
        const end = along ? sx + sw : sy + sh;
        const pieces: ReactNode[] = [];
        let at = start;
        for (const [i, g] of gaps.entries()) {
          pieces.push(along ? wall(at, sy, g.from - at, sh, `${side}${i}`) : wall(sx, at, sw, g.from - at, `${side}${i}`));
          at = g.to;
        }
        pieces.push(along ? wall(at, sy, end - at, sh, `${side}end`) : wall(sx, at, sw, end - at, `${side}end`));
        return pieces;
      })}
    </g>
  );
}

const NAME_CHAR = 9.6; // the pixel font at 16px, on average
const ROLE_CHAR = 6.7; // the UI font at 12px

/** Cuts text to fit a width, with an ellipsis. */
function fit(text: string, width: number, perChar: number): string {
  const max = Math.floor(width / perChar);
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`;
}

/** A room's name plate, top-left inside it: what it is, and who works there. Never wider than `maxW`. */
function Plate({ rect, name, role, maxW, dim = false }: { rect: Rect; name: string; role: string; maxW: number; dim?: boolean }) {
  const inner = maxW - 26;
  const shownName = fit(name, inner, NAME_CHAR);
  const shownRole = fit(role, inner, ROLE_CHAR);
  const w = Math.min(maxW, Math.max(shownName.length * NAME_CHAR, shownRole.length * ROLE_CHAR) + 26);
  return (
    <g className={`plate${dim ? " plate-dim" : ""}`}>
      <rect x={rect.x + 14} y={rect.y + 14} width={w} height={44} rx={6} />
      <text className="plate-name" x={rect.x + 26} y={rect.y + 33}>
        {shownName}
      </text>
      <text className="plate-role" x={rect.x + 26} y={rect.y + 50}>
        {shownRole}
      </text>
    </g>
  );
}

/** How wide a room's plate may be: inside the room, and clear of a doorway in its top wall. */
export function plateWidth(room: Room): number {
  const topDoor = room.doors.find((d) => d.side === "top");
  return (topDoor ? topDoor.from - room.rect.x : room.rect.w) - 14 - 10;
}

/** Floors, walls and plates for every room on the plan. */
export function Rooms({ layout, leadName }: { layout: OfficeLayout; leadName: string }) {
  const roomOf = (kind: Room["kind"]) => layout.rooms.find((r) => r.kind === kind)!;
  const plate = (kind: Room["kind"], name: string, role: string, dim = false) => (
    <Plate key={kind} rect={roomOf(kind).rect} name={name} role={role} maxW={plateWidth(roomOf(kind))} dim={dim} />
  );
  const top = Math.min(...layout.rooms.map((r) => r.rect.y));
  return (
    <g aria-hidden="true">
      {layout.rooms.map((room) => (
        <Shell key={room.kind} room={room} top={top} />
      ))}
      {plate("lead", `${leadName}'s office`, "Lead · plans the work")}
      {plate("eng", "Engineering floor", "Builders' desks")}
      {plate("lounge", "Lounge", "Free builders wait here")}
      {plate("you", "Your desk", "Ready for you, and your questions")}
      {/* Who works there is on their name tag; the plate says what the room is for. */}
      {layout.checkRooms.map((c) => plate(c.role, checker(c.role).room, c.hired ? checker(c.role).plate : "Not hired yet", !c.hired))}
    </g>
  );
}

/** A ping-pong table, for the lounge. */
function PingPong() {
  return (
    <g>
      <Px x={0} y={0} w={40} h={22} c="var(--px-leaf-dark)" />
      <Px x={1} y={1} w={38} h={20} c="var(--px-leaf)" />
      <Px x={1} y={10} w={38} h={1} c="var(--px-paper)" />
      <Px x={19} y={0} w={2} h={22} c="var(--px-metal-dark)" />
      <Px x={2} y={22} w={2} h={3} c="var(--px-metal-dark)" />
      <Px x={36} y={22} w={2} h={3} c="var(--px-metal-dark)" />
      <Px x={8} y={5} w={2} h={2} c="var(--px-pot)" />
      <Px x={30} y={14} w={2} h={2} c="var(--px-pot)" />
      <Px x={26} y={6} w={1} h={1} c="var(--px-paper)" />
    </g>
  );
}

/** A rug, in art pixels. */
function Rug({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <Px x={x} y={y} w={w} h={h} c="var(--px-rug)" />
      <Px x={x + 2} y={y + 2} w={w - 4} h={1} c="var(--px-rug-dot)" />
      <Px x={x + 2} y={y + h - 3} w={w - 4} h={1} c="var(--px-rug-dot)" />
    </g>
  );
}

const DRAW: Record<Prop["kind"], (p: Prop) => ReactNode> = {
  rug: (p) => <Rug x={0} y={0} w={Math.floor(p.rect.w / P)} h={Math.floor(p.rect.h / P)} />,
  table: () => <RoundTable x={0} y={0} />,
  bookshelf: () => <Bookshelf x={0} y={0} />,
  plant: () => <FloorPlant x={0} y={0} />,
  sofa: (p) => <Sofa w={Math.floor(p.rect.w / P)} />,
  cooler: () => <WaterCooler x={0} y={0} />,
  pingpong: () => <PingPong />,
  bench: () => <LabBench />,
  safe: () => <Safe />,
  eyechart: () => <EyeChart />,
  rack: () => <ServerRack />,
  books: () => <Books />,
};

/** Everything in the rooms that isn't anyone's desk, where the layout puts it (and walks go around it). */
export function Furnishings({ layout }: { layout: OfficeLayout }) {
  const unlit = new Set(layout.checkRooms.filter((c) => !c.hired).map((c) => c.role as string));
  // Rugs first, so whatever stands on them is drawn over them.
  const props = [...layout.props].sort((a, b) => Number(!a.flat) - Number(!b.flat));
  return (
    <g aria-hidden="true">
      {props.map((p, i) => (
        <PixelGroup key={i} x={p.rect.x} y={p.rect.y}>
          <g className={unlit.has(p.room) ? "unlit" : undefined} transform={p.scale === 1 ? undefined : `scale(${p.scale})`}>
            {DRAW[p.kind](p)}
          </g>
        </PixelGroup>
      ))}
    </g>
  );
}

/** A checker's room nobody is hired for: the desk is there, the lights are off. */
export function EmptyCheckRoom({ room, index }: { room: CheckRoom; index: number }) {
  return (
    <g className="vacant unlit" aria-hidden="true">
      <DeskSet desk={room.seat.desk} on={false} lead={false} index={index} />
    </g>
  );
}

/** Your desk: a desk of your own, the pile of pull requests ready for you, and your open questions. Memoised so panning skips it. */
export const YourDesk = memo(function YourDesk({ layout, tasks, questions }: { layout: OfficeLayout; tasks: Task[]; questions: number }) {
  const box = layout.yours;
  const ready = tasks.filter((t) => t.status === "review").length;
  return (
    <g aria-hidden="true">
      <DeskSet desk={{ x: box.x, y: box.y, w: box.w, h: 60 }} on={ready + questions > 0} lead={false} index={2} />
      <PixelGroup x={box.x} y={box.y + 84}>
        <Px x={0} y={0} w={22} h={14} c="var(--px-wood)" />
        <Px x={0} y={0} w={22} h={1} c="var(--px-wood-light)" />
        <Px x={0} y={14} w={22} h={3} c="var(--px-wood-dark)" />
        <Px x={3} y={2} w={14} h={11} c="var(--px-tray)" />
        {Array.from({ length: Math.min(ready, 6) }, (_, i) => (
          <g key={i}>
            <Px x={4} y={10 - i * 2} w={12} h={2} c="var(--px-paper)" />
            <Px x={4} y={11 - i * 2} w={12} h={1} c="var(--px-desk-edge)" />
          </g>
        ))}
      </PixelGroup>
      {/* Two counts, one per line, beside the table: what's ready for you, and your open questions. */}
      <text className="review-count" x={box.x + 25 * P} y={box.y + 84 + 8 * P}>
        {ready}
      </text>
      <text className="floor-label count-label" x={box.x + 25 * P + 26} y={box.y + 84 + 8 * P}>
        ready for you
      </text>
      <text className="review-count" x={box.x + 25 * P} y={box.y + 84 + 18 * P}>
        {questions}
      </text>
      <text className="floor-label count-label" x={box.x + 25 * P + 26} y={box.y + 84 + 18 * P}>
        {questions === 1 ? "question" : "questions"}
      </text>
    </g>
  );
});
