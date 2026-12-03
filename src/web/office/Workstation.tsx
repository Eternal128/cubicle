// One agent's desk: a white desk with monitor(s), keyboard and a personal
// touch, and an empty chair (the person, drawn in the people layer, covers it
// when seated). The whole bay is the click target that opens the agent drawer.
import { type KeyboardEvent, memo, type ReactNode } from "react";
import { checker, isChecker, noun } from "../../shared/checkers.js";
import type { Agent } from "../../shared/types.js";
import { STATUS_LABEL } from "./colors.js";
import type { Rect, Seat } from "./layout.js";
import { Chair, DeskLamp, DeskTop, Keyboard, Monitor, Mug, Papers, SmallPlant, Tower } from "./pixel/furniture.js";
import { P, PixelGroup } from "./pixel/Px.js";

interface Props {
  agent: Agent;
  seat: Seat;
  index: number;
  selected: boolean;
  onSelect: (agentId: string) => void;
}

/** Desk decorations, by desk number, so every desk looks a bit different. */
function extras(index: number, w: number): ReactNode {
  switch (index % 4) {
    case 0:
      return (
        <>
          <SmallPlant x={2} y={-5} />
          <Mug x={w - 8} y={5} />
        </>
      );
    case 1:
      return (
        <>
          <Tower x={2} y={-4} />
          <Papers x={w - 10} y={2} />
        </>
      );
    case 2:
      return (
        <>
          <DeskLamp x={w - 9} y={-2} />
          <Mug x={3} y={5} />
        </>
      );
    default:
      return (
        <>
          <Papers x={2} y={2} />
          <SmallPlant x={w - 9} y={-5} />
        </>
      );
  }
}

export function DeskSet({ desk, on, lead, index }: { desk: Rect; on: boolean; lead: boolean; index: number }) {
  const w = Math.floor(desk.w / P);
  const mid = Math.floor(w / 2);
  return (
    <PixelGroup x={desk.x} y={desk.y}>
      <DeskTop w={w} />
      {lead ? (
        <>
          <Monitor x={mid - 15} y={-4} on={on} variant={0} />
          <Monitor x={mid + 1} y={-4} on={on} variant={1} />
        </>
      ) : (
        <Monitor x={mid - 7} y={-4} on={on} variant={index} />
      )}
      <Keyboard x={mid - 8} y={8} />
      {extras(lead ? 3 : index, w)}
    </PixelGroup>
  );
}

// Memoised so panning the office, and other agents' changes, skip this desk.
export const Workstation = memo(function Workstation({ agent, seat, index, selected, onSelect }: Props) {
  const { room } = seat;
  const lead = agent.role === "lead";
  const on = agent.status === "thinking" || agent.status === "working";
  const role = lead ? "lead" : isChecker(agent.role) ? noun(checker(agent.role)) : "worker";
  const label = `${agent.name}, ${role}. ${STATUS_LABEL[agent.status]}${agent.activity ? `: ${agent.activity}` : ""}. Open activity.`;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(agent.id);
    }
  };

  return (
    <g
      className={`station${selected ? " selected" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      onClick={() => onSelect(agent.id)}
      onKeyDown={onKey}
    >
      <rect className="hit" x={room.x} y={room.y} width={room.w} height={room.h} rx={6} />
      <DeskSet desk={seat.desk} on={on} lead={lead} index={index} />
      <PixelGroup x={seat.seat.cx - 7 * P} y={seat.seat.cy + P}>
        <Chair x={0} y={0} />
      </PixelGroup>
    </g>
  );
});

/** A desk nobody sits at yet. */
export function VacantDesk({ room, index }: { room: Rect; index: number }) {
  const desk = { x: room.x + 12, y: room.y + 12, w: room.w - 24, h: 60 };
  return (
    <g className="vacant" aria-hidden="true">
      <DeskSet desk={desk} on={false} lead={false} index={index} />
      <PixelGroup x={room.x + room.w / 2 - 7 * P} y={desk.y + 68}>
        <Chair x={0} y={0} />
      </PixelGroup>
      <text className="floor-label" x={room.x + room.w / 2} y={room.y + room.h - 6} textAnchor="middle">
        Empty desk
      </text>
    </g>
  );
}
