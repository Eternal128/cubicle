// The rooms on the floor plan: floors, glass walls with doorways, a name
// plate in each, and what's in them. The lead's office and the lounge on the
// left; the engineering floor in the middle; a room per checker (hired or
// not); and your desk, where finished work and questions wait for you.
import type { ReactNode } from "react";
import { checker, type CheckerRole } from "../../shared/checkers.js";
import type { Agent, Task } from "../../shared/types.js";
import type { CheckRoom, Door, OfficeLayout, Rect, Room } from "./layout.js";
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

const PROPS: Record<CheckerRole, () => ReactNode> = {
  qa: LabBench,
  security: Safe,
  accessibility: EyeChart,
  performance: ServerRack,
  reviewer: Books,
};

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

/** A room's name plate, top-left inside it: what it is, and who works there. */
function Plate({ rect, name, role, dim = false }: { rect: Rect; name: string; role: string; dim?: boolean }) {
  const w = Math.max(name.length * 9.6, role.length * 6.7) + 26;
  return (
    <g className={`plate${dim ? " plate-dim" : ""}`}>
      <rect x={rect.x + 14} y={rect.y + 14} width={w} height={44} rx={6} />
      <text className="plate-name" x={rect.x + 26} y={rect.y + 33}>
        {name}
      </text>
      <text className="plate-role" x={rect.x + 26} y={rect.y + 50}>
        {role}
      </text>
    </g>
  );
}

/** Floors, walls and plates for every room on the plan. */
export function Rooms({ layout, leadName, agents }: { layout: OfficeLayout; leadName: string; agents: Agent[] }) {
  const roomOf = (kind: Room["kind"]) => layout.rooms.find((r) => r.kind === kind)!;
  const top = Math.min(...layout.rooms.map((r) => r.rect.y));
  return (
    <g aria-hidden="true">
      {layout.rooms.map((room) => (
        <Shell key={room.kind} room={room} top={top} />
      ))}
      <Plate rect={roomOf("lead").rect} name={`${leadName}'s office`} role="Lead · plans the work" />
      <Plate rect={roomOf("eng").rect} name="Engineering floor" role="Builders' desks" />
      <Plate rect={roomOf("lounge").rect} name="Lounge" role="Free builders wait here" />
      <Plate rect={roomOf("you").rect} name="Your desk" role="Ready for you, and your questions" />
      {layout.checkRooms.map((c) => {
        const info = checker(c.role);
        const who = agents.find((a) => a.role === c.role);
        return (
          <Plate
            key={c.role}
            rect={c.room}
            name={info.room}
            role={c.hired && who ? `${info.title} · ${who.name}` : `${info.title} · not hired`}
            dim={!c.hired}
          />
        );
      })}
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

/** The things in each room that aren't anyone's desk. */
export function Furnishings({ layout }: { layout: OfficeLayout }) {
  const roomOf = (kind: Room["kind"]) => layout.rooms.find((r) => r.kind === kind)!.rect;
  const art = (v: number) => Math.floor(v / P);
  const lead = roomOf("lead");
  const lounge = roomOf("lounge");
  const eng = roomOf("eng");
  const sofaW = art(layout.lounge.w);
  return (
    <g aria-hidden="true">
      {/* The lead's office: a rug with a small table for planning, books and a plant. */}
      <PixelGroup x={lead.x} y={lead.y}>
        <Rug x={art(lead.w) / 2 - 22} y={art(lead.h) - 34} w={44} h={24} />
        <RoundTable x={art(lead.w) / 2 - 6} y={art(lead.h) - 27} />
        <Bookshelf x={4} y={art(lead.h) - 20} />
        <FloorPlant x={art(lead.w) - 14} y={art(lead.h) - 21} />
      </PixelGroup>
      {/* The lounge: a sofa and coffee table on a rug, the water cooler, a ping-pong table, books and plants. */}
      <PixelGroup x={lounge.x} y={lounge.y}>
        <Rug x={art(layout.lounge.x - lounge.x) - 4} y={art(layout.lounge.y - lounge.y) - 4} w={sofaW + 8} h={40} />
        <WaterCooler x={art(lounge.w) - 14} y={art(layout.lounge.y - lounge.y)} />
        <g transform={`translate(${art(lounge.w) / 2 - 20} ${art(lounge.h) - 64})`}>
          <PingPong />
        </g>
        <Bookshelf x={4} y={art(lounge.h) - 20} />
        <FloorPlant x={art(lounge.w) - 14} y={art(lounge.h) - 21} />
      </PixelGroup>
      <PixelGroup x={layout.lounge.x} y={layout.lounge.y}>
        <Sofa w={sofaW} />
        <RoundTable x={Math.floor(sofaW / 2) - 6} y={20} />
      </PixelGroup>
      {/* A plant in the engineering floor's top-right corner, and one by the hand-in table. */}
      <PixelGroup x={eng.x} y={eng.y}>
        <FloorPlant x={art(eng.w) - 14} y={4} />
        <FloorPlant x={4} y={art(eng.h) - 22} />
      </PixelGroup>
      {layout.checkRooms.map((c) => {
        const Prop = PROPS[c.role];
        const below = c.room.y > layout.corridors.h1y;
        // Rooms below the floor keep their props bottom-left; rooms on the right, bottom-right (away from the walkway to their door).
        const x = below ? 4 : art(c.room.w) - 4 - (c.role === "performance" ? 34 : 26);
        return (
          <PixelGroup key={c.role} x={c.room.x} y={c.room.y}>
            <g className={c.hired ? undefined : "unlit"} transform={`translate(${x} ${art(c.room.h) - 34})`}>
              {c.role === "performance" ? (
                // A row of racks: it's the server room.
                <>
                  <g transform="scale(2)">
                    <ServerRack />
                  </g>
                  <g transform="translate(-24 0) scale(2)">
                    <ServerRack />
                  </g>
                </>
              ) : (
                <g transform="scale(2)">
                  <Prop />
                </g>
              )}
            </g>
          </PixelGroup>
        );
      })}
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

/** Your desk: a desk of your own, the pile of pull requests ready for you, and your open questions. */
export function YourDesk({ layout, tasks, questions }: { layout: OfficeLayout; tasks: Task[]; questions: number }) {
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
}
