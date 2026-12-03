// One person in the office: their sprite in the right pose and direction,
// a two-frame animation (walking, typing), the chair when seated, a "?" or "!"
// when they need you, and a name tag that follows them around.
import { memo } from "react";
import { checker, isChecker } from "../../../shared/checkers.js";
import { SKILLS } from "../../../shared/skills.js";
import type { Agent } from "../../../shared/types.js";
import { Chair } from "./furniture.js";
import { type Facing, type Frame, lookFor, PERSON_H, PERSON_W, paletteFor, personRows } from "./person.js";
import { P, PixelGroup, Px, Sprite } from "./Px.js";

export type Pose = "seated" | "standing" | "walking" | "lounging";

const HALF_W = (PERSON_W * P) / 2;
const TOP = 26; // office units from the sprite's top to its centre
const lookStyle = (name: string) => lookFor(name).style;
const costumeOf = (name: string) => lookFor(name).costume;

interface Props {
  agent: Agent;
  x: number;
  y: number;
  pose: Pose;
  facing: Facing;
}

function frames(pose: Pose, facing: Facing, working: boolean): [Frame, Frame | null] {
  if (pose === "walking") return facing === "left" || facing === "right" ? ["stand", "stepA"] : ["stepA", "stepB"];
  if (pose === "seated" && working) return ["typeA", "typeB"];
  if (pose === "lounging") return ["sit", null];
  return ["stand", null];
}

// Memoised: the people layer re-renders on its clock and whenever anyone
// turns or changes pose, and most people haven't changed when it does.
export const PixelPerson = memo(function PixelPerson({ agent, x, y, pose, facing }: Props) {
  const working = agent.status === "working" || agent.status === "thinking";
  const look: Facing = pose === "seated" ? "up" : pose === "walking" ? facing : "down";
  const [a, b] = frames(pose, look, working);
  const palette = paletteFor(agent.name);
  const flip = look === "left";
  const left = x - HALF_W;
  const top = y - TOP;
  const upright = pose === "standing" || pose === "walking";

  return (
    <g className={`pixel-person status-${agent.status} pose-${pose}${agent.status === "off" ? " is-off" : ""}`}>
      {upright && (
        <PixelGroup x={left + P} y={top + (PERSON_H - 2) * P}>
          <Px x={1} y={0} w={8} h={2} c="var(--px-shadow)" />
          <Px x={0} y={1} w={10} h={1} c="var(--px-shadow)" />
        </PixelGroup>
      )}
      <g className={b ? `frames ${pose === "walking" ? "walk" : "type"}` : undefined}>
        <Sprite
          className="fa"
          rows={personRows(lookStyle(agent.name), look, a, costumeOf(agent.name))}
          palette={palette}
          x={left}
          y={top}
          flip={flip}
        />
        {b && (
          <Sprite
            className="fb"
            rows={personRows(lookStyle(agent.name), look, b, costumeOf(agent.name))}
            palette={palette}
            x={left}
            y={top}
            flip={flip}
          />
        )}
      </g>
      {pose === "seated" && (
        <PixelGroup x={x - 7 * P} y={y + P}>
          <Chair x={0} y={0} />
        </PixelGroup>
      )}
      {(agent.status === "waiting" || agent.status === "error") && <Alert x={x} y={top} kind={agent.status === "waiting" ? "?" : "!"} />}
    </g>
  );
});

/** A little pixel speech bubble with "?" or "!" over the head. */
function Alert({ x, y, kind }: { x: number; y: number; kind: "?" | "!" }) {
  const fill = kind === "?" ? "var(--waiting)" : "var(--error)";
  // The hop animation goes on a plain wrapper: on the PixelGroup it would
  // replace its translate and send the bubble to the corner.
  return (
    <g className="alert">
      <PixelGroup x={x + 2 * P} y={y - 13 * P}>
        <Px x={0} y={0} w={9} h={9} c="var(--px-ink)" />
        <Px x={1} y={1} w={7} h={7} c={fill} />
        <Px x={2} y={9} w={2} h={1} c="var(--px-ink)" />
        <Px x={2} y={8} w={2} h={1} c={fill} />
        {kind === "?" ? (
          <g fill="#fff">
            <Px x={3} y={2} w={3} h={1} />
            <Px x={5} y={3} w={1} h={1} />
            <Px x={4} y={4} w={1} h={1} />
            <Px x={4} y={6} w={1} h={1} />
          </g>
        ) : (
          <g fill="#fff">
            <Px x={4} y={2} w={1} h={3} />
            <Px x={4} y={6} w={1} h={1} />
          </g>
        )}
      </PixelGroup>
    </g>
  );
}

/** The dark name tag above a person: status dot, name, and what they're doing. */
export const NameTag = memo(function NameTag({
  agent,
  x,
  y,
  showActivity,
  talking = false,
}: {
  agent: Agent;
  x: number;
  y: number;
  showActivity: boolean;
  talking?: boolean;
}) {
  const activity = showActivity ? (agent.activity ?? null) : null;
  const height = activity || agent.paused ? 40 : 24;
  return (
    <foreignObject x={x - 95} y={y - TOP - height - 4} width={190} height={height} className="tag-fo">
      <div className="tag-wrap">
        <div className={`tag tag-${agent.status}${talking ? " tag-talking" : ""}`}>
          <span className="tag-name">
            <span className={`status-dot s-${agent.status}`} />
            {agent.name}
            {talking && (
              <span className="talking" aria-hidden="true" title="Talking: see the caption">
                <i />
                <i />
                <i />
              </span>
            )}
            {agent.role === "lead" ? (
              <span className="tag-role">Lead</span>
            ) : isChecker(agent.role) ? (
              <span className={`tag-role tag-skill skill-${agent.role}`}>{checker(agent.role).tag}</span>
            ) : (
              agent.skill && <span className={`tag-role tag-skill skill-${agent.skill}`}>{SKILLS[agent.skill].title}</span>
            )}
          </span>
          {agent.paused ? <span className="tag-activity">Paused</span> : activity && <span className="tag-activity">{activity}</span>}
        </div>
      </div>
    </foreignObject>
  );
});

/**
 * Two or more people on the sofa sit closer than their tags are wide, so they
 * share one row of names above it instead: no overlaps, nothing stacked into
 * the room above. Each name still opens that person's desk.
 */
export function LoungeTag({ agents, x, y, talking, onSelect }: { agents: Agent[]; x: number; y: number; talking: string | null; onSelect: (id: string) => void }) {
  // Four names fit; past that, three and a count (the rest are in the tooltip).
  const shown = agents.length > 4 ? agents.slice(0, 3) : agents;
  const rest = agents.slice(shown.length);
  return (
    <foreignObject x={x - 160} y={y - TOP - 28} width={320} height={24} className="tag-fo">
      <div className="tag-wrap">
        <div className="tag tag-lounge">
          {shown.map((a, i) => (
            <button key={a.id} type="button" className="tag-name lounge-name" onClick={() => onSelect(a.id)} aria-label={`Open ${a.name}'s desk`}>
              {i > 0 && <span className="lounge-sep" aria-hidden="true">·</span>}
              <span className={`status-dot s-${a.status}`} />
              {a.name}
              {talking === a.id && (
                <span className="talking" aria-hidden="true" title="Talking: see the caption">
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </button>
          ))}
          {rest.length > 0 && (
            <span className="tag-name lounge-more" title={rest.map((a) => a.name).join(", ")}>
              <span className="lounge-sep" aria-hidden="true">·</span>+{rest.length} more
              {rest.some((a) => a.id === talking) && (
                <span className="talking" aria-hidden="true" title="Talking: see the caption">
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </span>
          )}
        </div>
      </div>
    </foreignObject>
  );
}

