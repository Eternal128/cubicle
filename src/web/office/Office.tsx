// The office, in pixel art: a tiled hallway, a carpeted team floor with one
// desk per worker, the lead's office with its own door, a whiteboard showing
// the task board, a review table where pull requests pile up, and a lounge.
// Geometry comes from layoutOffice(); people are drawn last, on top.
import { useMemo } from "react";
import type { Task, TeamState } from "../../shared/types.js";
import { TASK_COLUMNS } from "../../shared/types.js";
import { layoutOffice, type OfficeLayout, type Rect, WALL } from "./layout.js";
import { places as placesFor } from "./paths.js";
import { People } from "./People.js";
import { Bookshelf, FloorPlant, RoundTable, Sofa, WaterCooler, Window } from "./pixel/furniture.js";
import { P, PixelGroup, Px } from "./pixel/Px.js";
import { VacantDesk, Workstation } from "./Workstation.js";

interface Props {
  state: TeamState;
  selectedId: string | null;
  onSelect: (agentId: string) => void;
}

export function Office({ state, selectedId, onSelect }: Props) {
  const lead = state.agents.find((a) => a.role === "lead");
  const workers = state.agents.filter((a) => a.role === "worker");
  const layout = useMemo(() => layoutOffice(workers.length), [workers.length]);
  const places = useMemo(() => placesFor(layout), [layout]);
  const { width, height } = layout;

  return (
    <svg
      className={`office${state.running ? " running" : ""}`}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={`The ${state.repoName} office: ${state.agents.length} agents`}
    >
      <Patterns />
      {/* The hallway floor runs past the office's edges, so a full-screen office sits on one continuous floor. */}
      <rect className="hallway" x={-width * 3} y={-height * 6} width={width * 7} height={height * 13} fill="url(#px-tiles)" />
      <TopWall layout={layout} />
      <TeamFloor layout={layout} />
      <LeadRoom room={layout.lead.room} name={lead?.name ?? "Lead"} />
      <Whiteboard box={layout.whiteboard} tasks={state.tasks} />
      <ReviewTable box={layout.tray} tasks={state.tasks} />
      <Lounge box={layout.lounge} />

      {lead && <Workstation agent={lead} seat={layout.lead} index={0} selected={selectedId === lead.id} onSelect={onSelect} />}
      {workers.map((agent, i) => {
        const seat = layout.workers[i];
        return seat ? (
          <Workstation key={agent.id} agent={agent} seat={seat} index={i} selected={selectedId === agent.id} onSelect={onSelect} />
        ) : null;
      })}
      {layout.vacant.map((room, i) => (
        <VacantDesk key={`${room.x}-${room.y}`} room={room} index={workers.length + i} />
      ))}

      <People state={state} places={places} width={width} selectedId={selectedId} onSelect={onSelect} />
    </svg>
  );
}

/** Floor textures, in office units on the pixel grid. */
function Patterns() {
  return (
    <defs>
      <pattern id="px-tiles" width={8 * P} height={8 * P} patternUnits="userSpaceOnUse">
        <rect width={8 * P} height={8 * P} fill="var(--px-tile)" />
        <rect width={8 * P} height={P} fill="var(--px-tile-line)" />
        <rect width={P} height={8 * P} fill="var(--px-tile-line)" />
      </pattern>
      <pattern id="px-carpet" width={8 * P} height={4 * P} patternUnits="userSpaceOnUse">
        <rect width={8 * P} height={4 * P} fill="var(--px-carpet)" />
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={i * P} y={(3 - i) * P} width={P} height={P} fill="var(--px-carpet-line)" />
        ))}
        {[0, 1, 2, 3].map((i) => (
          <rect key={`b${i}`} x={(4 + i) * P} y={i * P} width={P} height={P} fill="var(--px-carpet-line)" />
        ))}
      </pattern>
    </defs>
  );
}

function TopWall({ layout }: { layout: OfficeLayout }) {
  const w = Math.floor(layout.width / P);
  const h = Math.floor(WALL / P);
  const windows = [18, 66, 150, 210, 270].filter((x) => x + 30 < w);
  return (
    <PixelGroup x={0} y={0}>
      <Px x={0} y={0} w={w} h={h} c="var(--px-wall)" />
      {Array.from({ length: Math.floor(h / 3) }, (_, row) => (
        <Px key={row} x={0} y={row * 3 + 2} w={w} h={1} c="var(--px-wall-line)" />
      ))}
      {windows.map((x) => (
        <Window key={x} x={x} w={30} />
      ))}
      <Px x={0} y={h - 2} w={w} h={2} c="var(--px-wall-trim)" />
    </PixelGroup>
  );
}

/** The carpet under the team's desks. */
function TeamFloor({ layout }: { layout: OfficeLayout }) {
  const rooms = [...layout.workers.map((s) => s.room), ...layout.vacant];
  if (rooms.length === 0) return null;
  const x0 = Math.min(...rooms.map((r) => r.x)) - 12;
  const y0 = Math.min(...rooms.map((r) => r.y)) - 12;
  const x1 = Math.max(...rooms.map((r) => r.x + r.w)) + 12;
  const y1 = Math.max(...rooms.map((r) => r.y + r.h)) + 12;
  return (
    <g>
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="url(#px-carpet)" />
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} className="carpet-edge" />
      <text className="floor-label zone" x={x0 + 6} y={y1 + 14}>
        Team floor
      </text>
    </g>
  );
}

function LeadRoom({ room, name }: { room: Rect; name: string }) {
  const w = Math.floor(room.w / P);
  const h = Math.floor(room.h / P);
  const doorTop = h - 24;
  const doorBottom = h - 6;
  return (
    <g>
      <PixelGroup x={room.x} y={room.y}>
        <Px x={2} y={2} w={w - 4} h={h - 4} c="var(--px-office-floor)" />
        <Px x={10} y={30} w={w - 20} h={h - 44} c="var(--px-rug)" />
        <Px x={12} y={32} w={w - 24} h={1} c="var(--px-rug-dot)" />
        <Px x={12} y={h - 17} w={w - 24} h={1} c="var(--px-rug-dot)" />
        {/* Walls, with a doorway on the right */}
        <Px x={0} y={0} w={w} h={2} c="var(--px-wall-inner)" />
        <Px x={0} y={0} w={2} h={h} c="var(--px-wall-inner)" />
        <Px x={0} y={h - 2} w={w} h={2} c="var(--px-wall-inner)" />
        <Px x={w - 2} y={0} w={2} h={doorTop} c="var(--px-wall-inner)" />
        <Px x={w - 2} y={doorBottom} w={2} h={h - doorBottom} c="var(--px-wall-inner)" />
        <Px x={w - 2} y={doorTop} w={1} h={doorBottom - doorTop} c="var(--px-door)" />
        <Bookshelf x={6} y={h - 20} />
        <FloorPlant x={w - 30} y={h - 20} />
      </PixelGroup>
      <text className="floor-label zone" x={room.x + 4} y={room.y + room.h + 14}>
        {name}'s office
      </text>
    </g>
  );
}

const NOTE_COLORS: Record<Task["status"], string> = {
  backlog: "var(--px-note-1)",
  assigned: "var(--px-note-2)",
  in_progress: "var(--px-note-3)",
  review: "var(--px-note-4)",
  done: "var(--px-note-5)",
};

/** A whiteboard on legs, with a sticky note per task in each column. */
function Whiteboard({ box, tasks }: { box: Rect; tasks: Task[] }) {
  const w = Math.floor(box.w / P);
  const h = Math.floor(box.h / P);
  const colW = Math.floor((w - 4) / TASK_COLUMNS.length);
  const short: Record<Task["status"], string> = { backlog: "TO DO", assigned: "ASSIGNED", in_progress: "DOING", review: "REVIEW", done: "DONE" };
  return (
    <g aria-hidden="true">
      <PixelGroup x={box.x} y={box.y}>
        <Px x={3} y={h - 1} w={2} h={3} c="var(--px-metal-dark)" />
        <Px x={w - 5} y={h - 1} w={2} h={3} c="var(--px-metal-dark)" />
        <Px x={0} y={0} w={w} h={h} c="var(--px-metal-dark)" />
        <Px x={1} y={1} w={w - 2} h={h - 2} c="var(--px-board)" />
        <Px x={6} y={h - 2} w={14} h={1} c="var(--px-metal)" />
        <Px x={8} y={h - 3} w={4} h={1} c="var(--px-note-4)" />
        {TASK_COLUMNS.map((col, c) => {
          const x = 2 + c * colW;
          const items = tasks.filter((t) => t.status === col.status);
          return (
            <g key={col.status}>
              {c > 0 && <Px x={x} y={3} w={1} h={h - 7} c="var(--px-board-line)" />}
              {items.slice(0, 12).map((t, i) => (
                <Px key={t.id} x={x + 3 + (i % 6) * 5} y={9 + Math.floor(i / 6) * 5} w={4} h={4} c={NOTE_COLORS[t.status]} className="note" />
              ))}
            </g>
          );
        })}
      </PixelGroup>
      {TASK_COLUMNS.map((col, c) => (
        <text key={col.status} className="board-label" x={box.x + (2 + c * colW + 3) * P} y={box.y + 6 * P}>
          {short[col.status]} {tasks.filter((t) => t.status === col.status).length}
        </text>
      ))}
    </g>
  );
}

/** Pull requests waiting for the human: a stack of papers on a table. */
function ReviewTable({ box, tasks }: { box: Rect; tasks: Task[] }) {
  const inReview = tasks.filter((t) => t.status === "review").length;
  const w = 22;
  return (
    <g aria-hidden="true">
      <PixelGroup x={box.x} y={box.y + 6}>
        <Px x={0} y={0} w={w} h={14} c="var(--px-wood)" />
        <Px x={0} y={0} w={w} h={1} c="var(--px-wood-light)" />
        <Px x={0} y={14} w={w} h={3} c="var(--px-wood-dark)" />
        <Px x={2} y={17} w={2} h={4} c="var(--px-wood-dark)" />
        <Px x={w - 4} y={17} w={2} h={4} c="var(--px-wood-dark)" />
        <Px x={3} y={2} w={14} h={11} c="var(--px-tray)" />
        {Array.from({ length: Math.min(inReview, 6) }, (_, i) => (
          <g key={i}>
            <Px x={4} y={10 - i * 2} w={12} h={2} c="var(--px-paper)" />
            <Px x={4} y={11 - i * 2} w={12} h={1} c="var(--px-desk-edge)" />
          </g>
        ))}
      </PixelGroup>
      <text className="review-count" x={box.x + 25 * P} y={box.y + 6 + 9 * P}>
        {inReview}
      </text>
      <text className="floor-label" x={box.x + 25 * P} y={box.y + 6 + 14 * P}>
        to review
      </text>
    </g>
  );
}

function Lounge({ box }: { box: Rect }) {
  const w = Math.floor(box.w / P);
  const sofaW = Math.min(30, w - 14);
  return (
    <g aria-hidden="true">
      <PixelGroup x={box.x} y={box.y + 4}>
        <Sofa w={sofaW} />
        <RoundTable x={4} y={17} />
        <FloorPlant x={w - 11} y={-4} />
        <WaterCooler x={w - 10} y={13} />
      </PixelGroup>
      <text className="floor-label zone" x={box.x} y={box.y + box.h + 14}>
        Lounge
      </text>
    </g>
  );
}
