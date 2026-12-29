// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import type * as React from "react";
import { cn } from "@nexis/design";

/**
 * A figure and what it is made of. (The package's `Stat` shows its caption
 * only beside a change, and these figures don't have one.)
 */
export function Fact({ label, value, caption, className }: { label: string; value: React.ReactNode; caption?: string; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/60 bg-card p-4", className)}>
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className="truncate text-2xl leading-none font-semibold tracking-tight tabular-nums">{value}</span>
      {caption && (
        <span className="truncate text-[11px] text-muted-foreground" title={caption}>
          {caption}
        </span>
      )}
    </div>
  );
}
