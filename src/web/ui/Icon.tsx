// The UI's icons: Phosphor (MIT, see THIRD_PARTY_NOTICES.md), regular weight
// only. Each is imported as its SVG text, so only the icons listed here are
// built in, a few hundred bytes each, in one consistent style. They take the
// text colour and size of the button they sit in. A page that loads on demand
// (the blog) imports its own icons and draws them with SvgIcon, so the office
// doesn't carry them.
import arrowClockwise from "@phosphor-icons/core/regular/arrow-clockwise.svg?raw";
import arrowUpRight from "@phosphor-icons/core/regular/arrow-up-right.svg?raw";
import caretRight from "@phosphor-icons/core/regular/caret-right.svg?raw";
import clockCounterClockwise from "@phosphor-icons/core/regular/clock-counter-clockwise.svg?raw";
import cornersOut from "@phosphor-icons/core/regular/corners-out.svg?raw";
import gearSix from "@phosphor-icons/core/regular/gear-six.svg?raw";
import githubLogo from "@phosphor-icons/core/regular/github-logo.svg?raw";
import minus from "@phosphor-icons/core/regular/minus.svg?raw";
import moon from "@phosphor-icons/core/regular/moon.svg?raw";
import play from "@phosphor-icons/core/regular/play.svg?raw";
import plus from "@phosphor-icons/core/regular/plus.svg?raw";
import question from "@phosphor-icons/core/regular/question.svg?raw";
import rewind from "@phosphor-icons/core/regular/rewind.svg?raw";
import sidebarSimple from "@phosphor-icons/core/regular/sidebar-simple.svg?raw";
import speakerHigh from "@phosphor-icons/core/regular/speaker-high.svg?raw";
import speakerSlash from "@phosphor-icons/core/regular/speaker-slash.svg?raw";
import stop from "@phosphor-icons/core/regular/stop.svg?raw";
import sun from "@phosphor-icons/core/regular/sun.svg?raw";
import x from "@phosphor-icons/core/regular/x.svg?raw";

const ICONS = {
  "arrow-clockwise": arrowClockwise,
  "arrow-up-right": arrowUpRight,
  "caret-right": caretRight,
  "catch-up": clockCounterClockwise,
  "corners-out": cornersOut,
  gear: gearSix,
  github: githubLogo,
  minus,
  moon,
  play,
  plus,
  question,
  replay: rewind,
  sidebar: sidebarSimple,
  "speaker-high": speakerHigh,
  "speaker-slash": speakerSlash,
  stop,
  sun,
  x,
} as const;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** A decorative icon: the button around it carries the accessible name. */
export function Icon({ name }: { name: IconName }) {
  return <span className="icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

/** The same, for a Phosphor icon a lazy-loaded page imported itself (`@phosphor-icons/core/regular/<name>.svg?raw`). */
export function SvgIcon({ svg }: { svg: string }) {
  return <span className="icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}
