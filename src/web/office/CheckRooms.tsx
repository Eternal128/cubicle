// The checks wing: one small room per hired checker, along the bottom of the
// office, in the order they check a build. Each has walls, a doorway in its
// top wall, its own floor colour and one prop that says what happens there:
// a lab bench for QA, a safe for security, an eye chart for accessibility, a
// server rack for performance, and books for the code review.
import type { ReactNode } from "react";
import { checker, type CheckerRole } from "../../shared/checkers.js";
import type { CheckRoom } from "./layout.js";
import { P, PixelGroup, Px } from "./pixel/Px.js";

const INK = "var(--px-ink)";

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

function Room({ room: r }: { room: CheckRoom }) {
  const { room, role } = r;
  const w = Math.floor(room.w / P);
  const h = Math.floor(room.h / P);
  // The doorway, in art pixels from the room's left edge.
  const doorL = Math.round((r.doorX - room.x) / P) - 6;
  const doorR = doorL + 12;
  const Prop = PROPS[role];
  return (
    <g className={`check-room room-${role}`}>
      <PixelGroup x={room.x} y={room.y}>
        <Px x={2} y={2} w={w - 4} h={h - 4} c={`var(--px-room-${role})`} />
        {/* Walls, with a doorway in the top wall over the walkway */}
        <Px x={0} y={0} w={doorL} h={2} c="var(--px-wall-inner)" />
        <Px x={doorR} y={0} w={w - doorR} h={2} c="var(--px-wall-inner)" />
        <Px x={doorL} y={1} w={doorR - doorL} h={1} c="var(--px-door)" />
        <Px x={0} y={0} w={2} h={h} c="var(--px-wall-inner)" />
        <Px x={w - 2} y={0} w={2} h={h} c="var(--px-wall-inner)" />
        <Px x={0} y={h - 2} w={w} h={2} c="var(--px-wall-inner)" />
        <g transform={`translate(4 ${h - 19})`}>
          <Prop />
        </g>
      </PixelGroup>
      <text className="floor-label zone" x={room.x + 4} y={room.y + room.h + 14}>
        {checker(role).room}
      </text>
    </g>
  );
}

export function CheckRooms({ rooms }: { rooms: CheckRoom[] }) {
  return (
    <g aria-hidden="true">
      {rooms.map((r) => (
        <Room key={r.role} room={r} />
      ))}
    </g>
  );
}
