// A retro dialog bubble over someone's head. The text types itself out,
// game-style; with reduced motion it appears at once. The whole line is laid
// out from the start (the untyped part is invisible), so the bubble never
// grows or jumps while it types.
import { type CSSProperties, useEffect, useState } from "react";
import { BUBBLE_W, type BubbleBox, type Line } from "./dialog.js";

const CHAR_MS = 24;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function DialogBubble({ line, box }: { line: Line; box: BubbleBox }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? line.text.length : 0));

  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(line.text.length);
      return;
    }
    setShown(0);
    const timer = setInterval(() => {
      setShown((n) => {
        if (n >= line.text.length) {
          clearInterval(timer);
          return n;
        }
        return n + 1;
      });
    }, CHAR_MS);
    return () => clearInterval(timer);
  }, [line.id, line.text]);

  const width = BUBBLE_W;
  const height = 120;
  return (
    <foreignObject x={box.cx - width / 2} y={box.bottom - height} width={width} height={height} className="dialog-fo">
      <div className="dialog-wrap">
        <div className="dialog" role="status" aria-label={line.text} style={{ "--tail": `${box.tail}px` } as CSSProperties}>
          <span aria-hidden="true">{line.text.slice(0, shown)}</span>
          {shown < line.text.length && <span className="dialog-cursor" aria-hidden="true" />}
          <span aria-hidden="true" className="dialog-rest">
            {line.text.slice(shown)}
          </span>
        </div>
      </div>
    </foreignObject>
  );
}
