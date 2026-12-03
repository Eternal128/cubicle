// The people layer: every agent as an avatar that walks between places.
// choreography.ts decides the errands; this component moves each person
// along route() at walking pace, waits at the errand, then heads home.
// Drawn above the furniture so walkers never disappear behind a partition.
//
// Walking is drawn outside React: each frame writes the new position into the
// transform of the person's <g> and their name tag's <g>. React re-renders only
// when the scene (scene.ts) changes: who is shown, the draw order, a pose, a
// direction, who shares the sofa's row of names. Re-rendering every person on every frame was most of
// the office's work while the team moved about.
import { memo, type RefCallback, useCallback, useEffect, useRef, useState } from "react";
import type { TeamState } from "../../shared/types.js";
import type { Facing } from "./pixel/person.js";
import { LoungeTag, NameTag, PixelPerson, type Pose } from "./pixel/PixelPerson.js";
import { type Errand, errandsBetween, homeFor, type Place, resolve, samePlace } from "./choreography.js";
import { latestLine } from "./dialog.js";
import { length, type Places, type Point, pointAt, route, type Spot } from "./paths.js";
import { EMPTY_SCENE, onGrid, type Placed, sameScene, type Scene, sceneOf, translate } from "./scene.js";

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

/** Where a person was last drawn, so unchanged frames write nothing. */
interface Drawn {
  x: number;
  y: number;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export const People = memo(function People({
  state,
  places,
  width,
  selectedId,
  onSelect,
  clock,
}: {
  state: TeamState;
  places: Places;
  /** The office's width, so bubbles stay inside it. */
  width: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Replay: the moment being shown, so speech follows it instead of the real clock. */
  clock?: number;
}) {
  const walkers = useRef(new Map<string, Walker>());
  const stateRef = useRef(state);
  const prevState = useRef<TeamState | null>(null);
  const [scene, setScene] = useState<Scene>(EMPTY_SCENE);
  const sceneRef = useRef(scene);
  const realNow = useNow(400);
  const now = clock ?? realNow;
  // Positions live here and in the DOM, not in React state.
  const drawn = useRef(new Map<string, Drawn>());
  const bodies = useRef(new Map<string, SVGGElement>());
  const tags = useRef(new Map<string, SVGGElement>());

  // A person's <g>, or their tag's, as React mounts it: remember it and put it
  // where its person is now. Cached per id so React doesn't swap refs every render.
  const refs = useRef(new Map<string, RefCallback<SVGGElement>>());
  const refFor = useCallback((kind: "body" | "tag", id: string): RefCallback<SVGGElement> => {
    const key = `${kind}:${id}`;
    let ref = refs.current.get(key);
    if (!ref) {
      ref = (el) => {
        if (!el) return;
        const els = kind === "body" ? bodies.current : tags.current;
        els.set(id, el);
        const d = drawn.current.get(id);
        if (d) setTransform(el, translate(d.x, d.y));
        return () => {
          if (els.get(id) === el) els.delete(id);
        };
      };
      refs.current.set(key, ref);
    }
    return ref;
  }, []);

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
      const placed: Placed[] = [];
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
        const pose: Pose = w.path ? "walking" : samePlace(w.at, { kind: "desk" }) ? "seated" : inLounge ? "lounging" : "standing";
        placed.push({ id: agent.id, ...onGrid(w.pos), pose, facing: w.facing, lounge: inLounge });
      }

      const next = sceneOf(placed);
      for (const p of placed) {
        const old = drawn.current.get(p.id);
        if (old && old.x === p.x && old.y === p.y) continue;
        drawn.current.set(p.id, { x: p.x, y: p.y });
        const body = bodies.current.get(p.id);
        const tag = tags.current.get(p.id);
        if (body) setTransform(body, translate(p.x, p.y));
        if (tag) setTransform(tag, translate(p.x, p.y));
      }
      if (!sameScene(sceneRef.current, next)) {
        sceneRef.current = next;
        setScene(next);
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [places]);

  // Who's talking: the newest speaker's name tag says so; the words go in the caption, not over their head.
  const talking = latestLine(state, now)?.agentId ?? null;
  const byId = new Map(state.agents.map((a) => [a.id, a]));
  // Back to front (by y), so people lower on screen stand in front.
  const shown = scene.order.flatMap((id) => {
    const agent = byId.get(id);
    const look = scene.looks[id];
    return agent && look ? [{ agent, ...look }] : [];
  });
  // Two or more on the sofa share one row of names (see LoungeTag); one keeps their own tag.
  const shared = new Set(scene.sofa?.ids ?? []);
  const loungers = (scene.sofa?.ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // Drawn at the origin: the frame loop moves each <g> to where its person is.
  return (
    <g className="people">
      {shown.map(({ agent, pose, facing }) => (
        <g
          key={agent.id}
          ref={refFor("body", agent.id)}
          className={`person${selectedId === agent.id ? " selected" : ""}`}
          onClick={() => onSelect(agent.id)}
        >
          <PixelPerson agent={agent} x={0} y={0} pose={pose} facing={facing} />
        </g>
      ))}
      {scene.sofa && loungers.length >= 2 && (
        <g className="tag-layer">
          <LoungeTag agents={loungers} x={scene.sofa.x} y={scene.sofa.y} talking={talking} onSelect={onSelect} />
        </g>
      )}
      {shown.map(({ agent, pose }) =>
        shared.has(agent.id) ? null : (
          <g key={`tag-${agent.id}`} ref={refFor("tag", agent.id)} className="tag-layer" onClick={() => onSelect(agent.id)}>
            <NameTag agent={agent} x={0} y={0} showActivity={pose === "seated" && agent.status !== "off"} talking={talking === agent.id} />
          </g>
        ),
      )}
    </g>
  );
});

/**
 * Moves a person's <g> without React. Skips writing an unchanged value: even
 * that counts as a change to the page, and the probe in test/e2e counts them.
 */
function setTransform(el: SVGGElement, transform: string) {
  if (el.getAttribute("transform") !== transform) el.setAttribute("transform", transform);
}

/** A clock that ticks while a line might need to appear or disappear. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
