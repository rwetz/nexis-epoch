// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The art at the foot of the sidebar: a loss landscape seen from above, as
 * contour lines, with a descent settling into its minimum. The same
 * contours are behind the mark on Epoch's app icon.
 */
import * as React from "react";
import { cn } from "@nexis/design";

const W = 224;
const H = 176;
/** The minimum the descent ends in. */
const MIN = { x: 92, y: 118 };

/** One closed contour, `level` steps out from the minimum. */
function contour(level: number): string {
  const steps = 64;
  const r = 7 + level * 11 + level * level * 0.55;
  // Outer rings lean up and to the right, as a real basin is rarely round.
  const cx = MIN.x + level * 2.6;
  const cy = MIN.y - level * 1.8;
  const points = Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    const wave = 1 + 0.1 * Math.sin(a * 2 + 0.6 + level * 0.12) + 0.055 * Math.sin(a * 3 - 1.1 + level * 0.3) + 0.03 * Math.sin(a * 5 + level * 0.5);
    return [cx + Math.cos(a) * r * wave * 1.25, cy + Math.sin(a) * r * wave * 0.86] as const;
  });
  return smooth(points, true);
}

/** Catmull-Rom through the points, as cubic Béziers. */
function smooth(p: readonly (readonly [number, number])[], closed: boolean): string {
  const at = (i: number) => (closed ? p[(i + p.length) % p.length] : p[Math.max(0, Math.min(p.length - 1, i))]);
  const f = (n: number) => n.toFixed(1);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
  }
  return closed ? `${d}Z` : d;
}

const RINGS = Array.from({ length: 12 }, (_, i) => contour(i));
/** Steps of a descent: long at first, then short ones that settle. */
const STEPS = [[196, 40], [150, 62], [160, 88], [122, 92], [120, 112], [103, 108], [MIN.x, MIN.y]] as const;
const DESCENT = smooth(STEPS, false);

export function LossLandscape({ className }: { className?: string }) {
  const id = React.useId();
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" className={cn("epoch-landscape pointer-events-none block w-full", className)}>
      <defs>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset="0.45" stopColor="white" stopOpacity="1" />
        </linearGradient>
        <mask id={`${id}-mask`}>
          <rect width={W} height={H} fill={`url(#${id}-fade)`} />
        </mask>
      </defs>
      <g mask={`url(#${id}-mask)`}>
        {RINGS.map((d, i) => (
          <path key={i} d={d} fill="currentColor" fillOpacity={0.022} stroke="currentColor" strokeOpacity={0.34 - i * 0.018} strokeWidth={i % 4 === 0 ? 1.1 : 0.7} />
        ))}
        <path d={DESCENT} pathLength={1} className="epoch-descent fill-none stroke-brand" strokeWidth={1.75} strokeLinecap="round" />
        {STEPS.slice(0, -1).map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={2} className="fill-sidebar stroke-brand" strokeWidth={1.25} />
        ))}
        <circle cx={MIN.x} cy={MIN.y} r={7} className="fill-brand/20" />
        <circle cx={MIN.x} cy={MIN.y} r={3.5} className="fill-brand" />
      </g>
    </svg>
  );
}
