// A retro dialog bubble over someone's head. The text types itself out,
// game-style; with reduced motion it appears at once.
import { useEffect, useState } from "react";
import type { Line } from "./dialog.js";

const CHAR_MS = 24;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function DialogBubble({ line, x, bottom }: { line: Line; x: number; bottom: number }) {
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

  const width = 220;
  const height = 96;
  return (
    <foreignObject x={x - width / 2} y={bottom - height} width={width} height={height} className="dialog-fo">
      <div className="dialog-wrap">
        <div className="dialog" role="status" aria-label={line.text}>
          <span aria-hidden="true">{line.text.slice(0, shown)}</span>
          {shown < line.text.length && <span className="dialog-cursor" aria-hidden="true" />}
        </div>
      </div>
    </foreignObject>
  );
}
