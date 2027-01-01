// The office, in pixel art, on the floor plan from the big-office design
// prototype: corridors between three columns of rooms (see layout.ts). The
// engineering floor has a desk per builder, the whiteboard and the hand-in
// table; each checker has a room; your desk shows what's waiting for you.
// Geometry comes from layoutOffice(); people are drawn last, on top.
//
// Panning and zooming change one transform. Everything inside it is memoised
// on what it draws (the layout, the tasks, an agent), so a drag doesn't make
// React re-render the rooms, walls and furniture: about 1,500 rects.
import { memo, type PointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Task, TeamState } from "../../shared/types.js";
import { TASK_COLUMNS } from "../../shared/types.js";
import { layoutOffice, type OfficeLayout, type Rect, WALL } from "./layout.js";
import { deskAgents } from "./choreography.js";
import { EmptyCheckRoom, Furnishings, Rooms, YourDesk } from "./Rooms.js";
import { type CheckerRole, isChecker } from "../../shared/checkers.js";
import { places as placesFor } from "./paths.js";
import { People } from "./People.js";
import { Window } from "./pixel/furniture.js";
import { P, PixelGroup, Px } from "./pixel/Px.js";
import { VacantDesk, Workstation } from "./Workstation.js";
import { FIT, isFit, MIN_SCALE, panBy, type View, zoomAt } from "./view.js";
import { Icon } from "../ui/Icon.js";

interface Props {
  state: TeamState;
  selectedId: string | null;
  onSelect: (agentId: string) => void;
  /** Replay: the moment being shown, so speech follows it instead of the real clock. */
  clock?: number;
}

export function Office({ state, selectedId, onSelect, clock }: Props) {
  const lead = state.agents.find((a) => a.role === "lead");
  const workers = deskAgents(state.agents); // builders, then each checker
  const builders = workers.filter((a) => a.role === "worker").length;
  // The rooms change only when someone is hired or let go: key the layout on who, not on the agents array.
  const roomKey = workers.flatMap((a) => (isChecker(a.role) ? [a.role] : [])).join(",");
  const layout = useMemo(() => layoutOffice(builders, roomKey ? (roomKey.split(",") as CheckerRole[]) : []), [builders, roomKey]);
  const places = useMemo(() => placesFor(layout), [layout]);
  const { width, height } = layout;
  const [view, setView] = useState<View>(FIT);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const justDragged = useRef(false);
  // The parent hands us a new onSelect each render; a stable one lets the
  // memoised desks and people skip re-rendering when only the team changed.
  const latestOnSelect = useRef(onSelect);
  useLayoutEffect(() => {
    latestOnSelect.current = onSelect;
  });
  const select = useCallback((id: string) => latestOnSelect.current(id), []);

  /** A screen point in office units. */
  const toOffice = (clientX: number, clientY: number) => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return { x: width / 2, y: height / 2 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const unitsPerPixel = () => 1 / (svgRef.current?.getScreenCTM()?.a ?? 1);

  // Drag with the cursor to move the office, at any zoom; pinch or Ctrl/⌘+scroll zooms; plain scroll moves it too.
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault(); // or the browser zooms the whole page along with the office
      const p = toOffice(e.clientX, e.clientY);
      setView((v) => zoomAt(v, Math.exp(-e.deltaY * 0.01), p.x, p.y, width, height));
    } else {
      const k = unitsPerPixel();
      setView((v) => panBy(v, -e.deltaX * k, -e.deltaY * k, width, height));
    }
  };
  // Listened to directly: React's wheel handlers are passive, so they can't keep the browser from zooming too.
  const latestOnWheel = useRef(onWheel);
  useLayoutEffect(() => {
    latestOnWheel.current = onWheel;
  });
  useEffect(() => {
    const svg = svgRef.current!;
    const listener = (e: WheelEvent) => latestOnWheel.current(e);
    svg.addEventListener("wheel", listener, { passive: false });
    return () => svg.removeEventListener("wheel", listener);
  }, []);
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return; // a click, not a drag
    if (!d.moved) {
      svgRef.current?.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    d.moved = true;
    d.x = e.clientX;
    d.y = e.clientY;
    const k = unitsPerPixel();
    setView((v) => panBy(v, dx * k, dy * k, width, height));
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  // A drag that ends over someone isn't a click on them.
  const onClickCapture = (e: { stopPropagation: () => void }) => {
    if (justDragged.current) e.stopPropagation();
    justDragged.current = false;
  };
  const zoomButton = (factor: number) => setView((v) => zoomAt(v, factor, width / 2, height / 2, width, height));

  // Keys: + and − zoom, 0 fits, arrows move the office.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const step = 60;
      if (e.key === "+" || e.key === "=") setView((v) => zoomAt(v, 1.4, width / 2, height / 2, width, height));
      else if (e.key === "-" || e.key === "_") setView((v) => zoomAt(v, 1 / 1.4, width / 2, height / 2, width, height));
      else if (e.key === "0") setView(FIT);
      else if (e.key.startsWith("Arrow")) {
        const dx = e.key === "ArrowLeft" ? step : e.key === "ArrowRight" ? -step : 0;
        const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
        setView((v) => panBy(v, dx, dy, width, height));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [width, height]);

  return (
    <>
      <svg
        ref={svgRef}
        className={`office${state.running ? " running" : ""}${isFit(view) ? "" : " zoomed"}${dragging ? " dragging" : ""}`}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={`The ${state.repoName} office: ${state.agents.length} agents`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => {
          justDragged.current = drag.current?.moved ?? false;
          endDrag();
        }}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
      >
        <Patterns />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <Building layout={layout} leadName={lead?.name ?? "Lead"} />
          <Whiteboard box={layout.whiteboard} tasks={state.tasks} />
          <HandInTable box={layout.tray} tasks={state.tasks} />
          <YourDesk layout={layout} tasks={state.tasks} questions={state.actionItems.filter((i) => i.answer === null).length} />
          <EmptyCheckRooms layout={layout} />

          {lead && <Workstation agent={lead} seat={layout.lead} index={0} selected={selectedId === lead.id} onSelect={select} />}
          {workers.map((agent, i) => {
            const seat = i < builders ? layout.workers[i] : layout.checkRooms.find((c) => c.role === agent.role)?.seat;
            return seat ? (
              <Workstation key={agent.id} agent={agent} seat={seat} index={i} selected={selectedId === agent.id} onSelect={select} />
            ) : null;
          })}
          <VacantDesks layout={layout} builders={builders} />

          <People state={state} places={places} width={width} selectedId={selectedId} onSelect={select} clock={clock} />
        </g>
      </svg>
      <div className="zoom-controls" role="group" aria-label="Zoom">
        <button className="icon-btn" onClick={() => zoomButton(1.4)} aria-label="Zoom in (+)" title="Zoom in (+)">
          <Icon name="plus" />
        </button>
        <button
          className="icon-btn"
          onClick={() => zoomButton(1 / 1.4)}
          aria-label="Zoom out (−)"
          title="Zoom out (−)"
          disabled={view.scale <= MIN_SCALE}
        >
          <Icon name="minus" />
        </button>
        <button className="icon-btn" onClick={() => setView(FIT)} aria-label="Fit the office (0)" title="Fit (0)" disabled={isFit(view)}>
          <Icon name="corners-out" />
        </button>
      </div>
    </>
  );
}

/** The building itself: floor, rooms, walls and furniture. Changes only with the layout. */
const Building = memo(function Building({ layout, leadName }: { layout: OfficeLayout; leadName: string }) {
  const { width, height } = layout;
  return (
    <>
      {/* The hallway floor runs past the office's edges, so a full-screen office sits on one continuous floor. */}
      <rect className="hallway" x={-width * 3} y={-height * 6} width={width * 7} height={height * 13} fill="url(#px-tiles)" />
      <Rooms layout={layout} leadName={leadName} />
      <OuterWalls layout={layout} />
      <TopWall layout={layout} />
      <Furnishings layout={layout} />
    </>
  );
});

/** Checker rooms nobody has been hired for yet. */
const EmptyCheckRooms = memo(function EmptyCheckRooms({ layout }: { layout: OfficeLayout }) {
  return <>{layout.checkRooms.map((c, i) => (!c.hired ? <EmptyCheckRoom key={c.role} room={c} index={i} /> : null))}</>;
});

/** Desks on the engineering floor with no builder at them. Numbered after the builders', so the desks keep their looks. */
const VacantDesks = memo(function VacantDesks({ layout, builders }: { layout: OfficeLayout; builders: number }) {
  return (
    <>
      {layout.vacant.map((room, i) => (
        <VacantDesk key={`${room.x}-${room.y}`} room={room} index={builders + i} />
      ))}
    </>
  );
});

/** Floor textures, in office units on the pixel grid. */
const Patterns = memo(function Patterns() {
  return (
    <defs>
      <pattern id="px-tiles" width={8 * P} height={8 * P} patternUnits="userSpaceOnUse">
        <rect width={8 * P} height={8 * P} fill="var(--px-tile)" />
        <rect width={8 * P} height={P} fill="var(--px-tile-line)" />
        <rect width={P} height={8 * P} fill="var(--px-tile-line)" />
      </pattern>
      {/* Wood planks: a light top edge, a dark seam, a joint every few boards. */}
      <pattern id="px-wood" width={32 * P} height={8 * P} patternUnits="userSpaceOnUse">
        <rect width={32 * P} height={8 * P} fill="var(--px-wood)" />
        <rect width={32 * P} height={P} fill="var(--px-wood-light)" />
        <rect y={7 * P} width={32 * P} height={P} fill="var(--px-wood-dark)" />
        <rect x={20 * P} width={P} height={8 * P} fill="var(--px-wood-dark)" />
      </pattern>
      {/* Lab tile lines, over a room's own floor colour. */}
      <pattern id="px-grid" width={16 * P} height={16 * P} patternUnits="userSpaceOnUse">
        <rect width={16 * P} height={P} fill="var(--px-grid-line)" />
        <rect width={P} height={16 * P} fill="var(--px-grid-line)" />
      </pattern>
      {/* The server room's floor plates. */}
      <pattern id="px-plate" width={12 * P} height={12 * P} patternUnits="userSpaceOnUse">
        <rect width={12 * P} height={12 * P} fill="var(--px-server)" />
        <rect width={12 * P} height={P} fill="var(--px-server-line)" />
        <rect width={P} height={12 * P} fill="var(--px-server-line)" />
        <rect x={5 * P} y={5 * P} width={2 * P} height={2 * P} fill="var(--px-server-dot)" />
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
});

function TopWall({ layout }: { layout: OfficeLayout }) {
  const w = Math.floor(layout.width / P);
  const h = Math.floor(WALL / P);
  // A window every 56 art pixels along the wall, like the prototype's.
  const windows = Array.from({ length: Math.floor((w - 40) / 56) }, (_, i) => 24 + i * 56);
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

const NOTE_COLORS: Record<Task["status"], string> = {
  backlog: "var(--px-note-1)",
  spec_ready: "var(--px-note-6)",
  assigned: "var(--px-note-2)",
  in_progress: "var(--px-note-3)",
  checks: "var(--px-note-7)",
  review: "var(--px-note-4)",
  done: "var(--px-note-5)",
};

/** A whiteboard on legs, with a sticky note per task in each column. */
const Whiteboard = memo(function Whiteboard({ box, tasks }: { box: Rect; tasks: Task[] }) {
  const w = Math.floor(box.w / P);
  const h = Math.floor(box.h / P);
  const colW = Math.floor((w - 4) / TASK_COLUMNS.length);
  // Sticky notes per row, so seven columns still fit on the board.
  const perRow = Math.max(1, Math.floor((colW - 4) / 5));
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
              {items.slice(0, perRow * 2).map((t, i) => (
                <Px
                  key={t.id}
                  x={x + 3 + (i % perRow) * 5}
                  y={9 + Math.floor(i / perRow) * 5}
                  w={4}
                  h={4}
                  c={NOTE_COLORS[t.status]}
                  className="note"
                />
              ))}
            </g>
          );
        })}
      </PixelGroup>
      {TASK_COLUMNS.map((col, c) => (
        <text key={col.status} className="board-label" x={box.x + (2 + c * colW + 3) * P} y={box.y + 6 * P}>
          {col.short} {tasks.filter((t) => t.status === col.status).length}
        </text>
      ))}
    </g>
  );
});

/** Finished work handed in for its checks: an in-tray on a low cabinet, collected by each checker in turn. */
const HandInTable = memo(function HandInTable({ box, tasks }: { box: Rect; tasks: Task[] }) {
  const inChecks = tasks.filter((t) => t.status === "checks").length;
  const w = Math.floor(box.w / P);
  return (
    <g aria-hidden="true">
      <PixelGroup x={box.x} y={box.y}>
        <Px x={0} y={0} w={w} h={8} c="var(--px-wood)" />
        <Px x={0} y={0} w={w} h={1} c="var(--px-wood-light)" />
        <Px x={0} y={8} w={w} h={2} c="var(--px-wood-dark)" />
        <Px x={3} y={1} w={w - 6} h={6} c="var(--px-tray)" />
        {Array.from({ length: Math.min(inChecks, 4) }, (_, i) => (
          <g key={i}>
            <Px x={4} y={5 - i} w={w - 8} h={1} c="var(--px-paper)" />
          </g>
        ))}
      </PixelGroup>
      <text className="review-count" x={box.x + box.w + 10} y={box.y + 22}>
        {inChecks}
      </text>
      <text className="floor-label count-label" x={box.x + box.w + 32} y={box.y + 22}>
        in checks
      </text>
    </g>
  );
});

/** The building's outer walls, with the front door at the foot of the right-hand corridor. */
function OuterWalls({ layout }: { layout: OfficeLayout }) {
  const bottom = layout.corridors.bottom;
  const door = { x: layout.corridors.c2x - 28, w: 56 };
  return (
    <g aria-hidden="true">
      <rect x={0} y={WALL} width={24} height={bottom + 24 - WALL} fill="var(--px-wall-trim)" />
      <rect x={layout.width - 24} y={WALL} width={24} height={bottom + 24 - WALL} fill="var(--px-wall-trim)" />
      <rect x={0} y={bottom} width={door.x} height={24} fill="var(--px-wall-trim)" />
      <rect x={door.x + door.w} y={bottom} width={layout.width - door.x - door.w} height={24} fill="var(--px-wall-trim)" />
      <rect x={door.x} y={bottom + 18} width={door.w} height={6} fill="var(--px-door)" />
    </g>
  );
}
