// The people layer: every agent as an avatar that walks between places.
// choreography.ts decides the errands; this component moves each person
// along route() at walking pace, waits at the errand, then heads home.
// Drawn above the furniture so walkers never disappear behind a partition.
import { useEffect, useRef, useState } from "react";
import type { Agent, TeamState } from "../../shared/types.js";
import type { Facing } from "./pixel/person.js";
import { LoungeTag, NameTag, PixelPerson, type Pose } from "./pixel/PixelPerson.js";
import { type Errand, errandsBetween, homeFor, type Place, resolve, samePlace } from "./choreography.js";
import { DialogBubble } from "./DialogBubble.js";
import { setWalkers } from "../sound/useSounds.js";
import { currentLines, layoutBubbles } from "./dialog.js";
import { length, type Places, type Point, pointAt, route, SOFA_SEATS, type Spot } from "./paths.js";

const SPEED = 150; // office units per second
const MAX_QUEUE = 4;

interface Walker {
  pos: Point;
  facing: Facing;
  at: Place;
  spot: Spot;
  path: Point[] | null;
  dist: number;
  total: number;
  errand: Errand | null;
  dwellUntil: number;
  queue: Errand[];
}

interface Drawn {
  x: number;
  y: number;
  pose: Pose;
  facing: Facing;
  /** Settled in the lounge (on the sofa or standing by it). */
  lounge: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function People({
  state,
  places,
  width,
  selectedId,
  onSelect,
}: {
  state: TeamState;
  places: Places;
  /** The office's width, so bubbles stay inside it. */
  width: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const walkers = useRef(new Map<string, Walker>());
  const stateRef = useRef(state);
  const prevState = useRef<TeamState | null>(null);
  const [drawn, setDrawn] = useState<Record<string, Drawn>>({});
  const now = useNow(400);
  const drawnRef = useRef(drawn);

  // New state: queue errands for whatever just happened.
  useEffect(() => {
    stateRef.current = state;
    for (const errand of errandsBetween(prevState.current, state)) {
      const w = walkers.current.get(errand.agentId);
      if (w && w.queue.length < MAX_QUEUE) w.queue.push(errand);
    }
    prevState.current = state;
  }, [state]);

  // Layout changed (team size): everyone back to their spot.
  useEffect(() => {
    walkers.current.clear();
  }, [places]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const reduced = prefersReducedMotion();

    const startWalk = (w: Walker, place: Place, agentId: string, errand: Errand | null) => {
      const target = resolve(place, agentId, stateRef.current, places);
      if (!target) return;
      const path = route(w.spot, target, places);
      w.path = path;
      w.dist = 0;
      w.total = length(path);
      w.at = place;
      w.spot = target;
      w.errand = errand;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const current = stateRef.current;
      const next: Record<string, Drawn> = {};
      let changed = false;

      for (const agent of current.agents) {
        let w = walkers.current.get(agent.id);
        const home = homeFor(agent, current);
        if (!w) {
          const spot = resolve(home, agent.id, current, places);
          if (!spot) continue;
          w = { pos: { x: spot.x, y: spot.y }, facing: "down", at: home, spot, path: null, dist: 0, total: 0, errand: null, dwellUntil: 0, queue: [] };
          walkers.current.set(agent.id, w);
        }

        if (w.path) {
          w.dist = reduced ? w.total : w.dist + SPEED * dt;
          const nextPos = pointAt(w.path, w.dist);
          const dx = nextPos.x - w.pos.x;
          const dy = nextPos.y - w.pos.y;
          if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
            w.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
          }
          w.pos = nextPos;
          if (w.dist >= w.total) {
            w.path = null;
            if (w.errand) w.dwellUntil = now + (reduced ? 0 : w.errand.dwellMs);
          }
        } else if (w.errand) {
          if (now >= w.dwellUntil) {
            const nextErrand = w.queue.shift() ?? null;
            startWalk(w, nextErrand ? nextErrand.to : home, agent.id, nextErrand);
          }
        } else if (w.queue.length > 0) {
          const nextErrand = w.queue.shift()!;
          startWalk(w, nextErrand.to, agent.id, nextErrand);
        } else if (!samePlace(w.at, home)) {
          startWalk(w, home, agent.id, null);
        }

        const inLounge = !w.path && w.at.kind === "sofa";
        const pose: Pose = w.path ? "walking" : samePlace(w.at, { kind: "desk" }) ? "seated" : inLounge && w.at.kind === "sofa" && w.at.index < SOFA_SEATS ? "lounging" : "standing";
        // Whole art pixels only, so sprites stay crisp while they move.
        const d = { x: Math.round(w.pos.x / 3) * 3, y: Math.round(w.pos.y / 3) * 3, pose, facing: w.facing, lounge: inLounge };
        next[agent.id] = d;
        const old = drawnRef.current[agent.id];
        if (!old || old.x !== d.x || old.y !== d.y || old.pose !== d.pose || old.facing !== d.facing) changed = true;
      }

      if (changed) {
        drawnRef.current = next;
        setDrawn(next);
      }
      setWalkers(Object.values(next).filter((d) => d.pose === "walking").length);
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [places]);

  // Draw back to front (by y), so people lower on screen stand in front.
  const order = state.agents.filter((a) => drawn[a.id]).sort((a, b) => drawn[a.id]!.y - drawn[b.id]!.y);
  // Two or more on the sofa share one row of names (see LoungeTag); one keeps their own tag.
  const loungers = order.filter((a) => drawn[a.id]!.lounge).sort((a, b) => drawn[a.id]!.x - drawn[b.id]!.x);
  const shared = loungers.length >= 2 ? new Set(loungers.map((a) => a.id)) : new Set<string>();
  const sofaAt = shared.size > 0 ? { x: (drawn[loungers[0]!.id]!.x + drawn[loungers.at(-1)!.id]!.x) / 2, y: Math.min(...loungers.map((a) => drawn[a.id]!.y)) } : null;
  const lift = new Map<string, number>();
  const lines = currentLines(state, now);
  // Above the name tag: the head top is 26 units up, the tag about 28 more.
  const bubbles = layoutBubbles(
    order.flatMap((agent) => {
      const line = lines.get(agent.id);
      const d = drawn[agent.id]!;
      return line ? [{ id: agent.id, x: d.x, bottom: d.y - (lift.get(agent.id) ?? 0) - 58, text: line.text, at: line.at }] : [];
    }),
    width,
  );
  return (
    <g className="people">
      {order.map((agent: Agent) => {
        const d = drawn[agent.id]!;
        return (
          <g key={agent.id} className={`person${selectedId === agent.id ? " selected" : ""}`} onClick={() => onSelect(agent.id)}>
            <PixelPerson agent={agent} x={d.x} y={d.y} pose={d.pose} facing={d.facing} />
          </g>
        );
      })}
      {sofaAt && (
        <g className="tag-layer">
          <LoungeTag agents={loungers} x={sofaAt.x} y={sofaAt.y} onSelect={onSelect} />
        </g>
      )}
      {order.map((agent: Agent) => {
        const d = drawn[agent.id]!;
        if (shared.has(agent.id)) return null;
        return (
          <g key={`tag-${agent.id}`} className="tag-layer" onClick={() => onSelect(agent.id)}>
            <NameTag
              agent={agent}
              x={d.x}
              y={d.y - (lift.get(agent.id) ?? 0)}
              showActivity={d.pose === "seated" && agent.status !== "off" && !lines.has(agent.id)}
            />
          </g>
        );
      })}
      {order.map((agent: Agent) => {
        const line = lines.get(agent.id);
        const box = bubbles.get(agent.id);
        return line && box ? <DialogBubble key={`say-${agent.id}`} line={line} box={box} /> : null;
      })}
    </g>
  );
}

/** A clock that ticks while bubbles might need to appear or disappear. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
