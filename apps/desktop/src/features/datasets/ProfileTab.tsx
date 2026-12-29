// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The shape of a dataset: a histogram or the most common values for every
 * column, and how strongly the numeric columns move together.
 */
import * as React from "react";
import { cn, SectionLabel } from "@nexis/design";
import { ErrorState } from "@epoch/components/states";
import { api } from "@epoch/lib/api";
import { formatCount, formatMetric } from "@epoch/lib/format";
import type { Bin, ColumnProfile, Correlation, Profile } from "@epoch/types/backend";
import { QueryWait } from "./QueryWait";
import { useCancellable } from "./useCancellable";

const percent = (part: number, whole: number) => {
  const p = whole === 0 ? 0 : (part / whole) * 100;
  return p > 0 && p < 0.1 ? "<0.1%" : `${Number(p.toFixed(1))}%`;
};

const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

function Histogram({ bins, format, label }: { bins: Bin[]; format(v: number): string; label: string }) {
  const max = Math.max(1, ...bins.map((b) => b.count));
  // Bars one wide around whole numbers: say the number, not its edges.
  const whole = bins.every((b) => b.hi - b.lo === 1 && Number.isInteger(b.lo + 0.5));
  const name = (b: Bin) => (whole ? format(b.lo + 0.5) : `${format(b.lo)} to ${format(b.hi)}`);
  const first = bins[0];
  const last = bins[bins.length - 1];
  return (
    <div className="flex flex-col gap-1">
      <div role="img" aria-label={label} className="flex h-20 items-end gap-px border-b border-border">
        {bins.map((b, i) => (
          <div key={i} className="group flex h-full min-w-0 flex-1 items-end" title={`${name(b)}: ${formatCount(b.count)}`}>
            <div
              className="w-full rounded-t-[2px] bg-(--series-1)/80 group-hover:bg-(--series-1)"
              style={{ height: b.count === 0 ? 0 : `${Math.max(2, (b.count / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10.5px] text-muted-foreground tabular-nums">
        <span>{format(whole ? first.lo + 0.5 : first.lo)}</span>
        {bins.length > 1 && <span>{format(whole ? last.lo + 0.5 : last.hi)}</span>}
      </div>
    </div>
  );
}

function TopValues({ top, rows }: { top: { value: string; count: number }[]; rows: number }) {
  const max = Math.max(1, ...top.map((t) => t.count));
  return (
    <ul className="flex flex-col gap-0.5">
      {top.slice(0, 5).map((t) => (
        <li key={t.value} className="relative flex h-5 items-center gap-2 overflow-hidden rounded-sm px-1.5 text-[11px]">
          <span aria-hidden className="absolute inset-y-0 left-0 rounded-sm bg-(--series-1)/25" style={{ width: `${(t.count / max) * 100}%` }} />
          <span className="relative truncate" title={t.value}>
            {t.value === "" ? <span className="text-muted-foreground">empty text</span> : t.value}
          </span>
          <span className="relative ml-auto shrink-0 text-muted-foreground tabular-nums">{percent(t.count, rows)}</span>
        </li>
      ))}
    </ul>
  );
}

function ColumnCard({ column, rows }: { column: ColumnProfile; rows: number }) {
  const { shape } = column;
  const facts = [
    column.nulls > 0 && `${percent(column.nulls, rows)} missing`,
    column.distinct > 0 && `${formatCount(column.distinct)} distinct`,
    shape.kind === "numeric" && `mean ${formatMetric(shape.mean)}`,
    shape.kind === "numeric" && shape.std !== null && `sd ${formatMetric(shape.std)}`,
  ].filter(Boolean);
  return (
    <section aria-label={column.name} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border/60 bg-card p-3">
      <header className="flex min-w-0 items-baseline gap-2">
        <h3 className="truncate text-xs font-medium" title={column.name}>
          {column.name}
        </h3>
        <span className="ml-auto shrink-0 text-[10.5px] text-muted-foreground lowercase">{column.dataType}</span>
      </header>
      <div className="flex-1">
        {shape.kind === "numeric" && <Histogram bins={shape.bins} format={formatMetric} label={`Distribution of ${column.name}`} />}
        {shape.kind === "time" && <Histogram bins={shape.bins} format={day} label={`Distribution of ${column.name}`} />}
        {shape.kind === "category" && <TopValues top={shape.top} rows={rows} />}
        {shape.kind === "none" && (
          <p className="py-4 text-center text-[11px] text-muted-foreground">{column.nulls === rows ? "No values" : "Nested values aren't summarised"}</p>
        )}
      </div>
      <p className="truncate text-[11px] text-muted-foreground tabular-nums">{facts.join(" · ")}</p>
    </section>
  );
}

/** Blue for together, orange for opposite, the surface for no relation. */
function CorrelationMatrix({ correlation }: { correlation: Correlation }) {
  const n = correlation.columns.length;
  return (
    <div className="nexis-scrollbar overflow-x-auto rounded-lg border border-border/60 bg-card p-3">
      <table className="border-separate border-spacing-0.5 text-[11px] tabular-nums">
        <thead>
          <tr>
            <td />
            {correlation.columns.map((c) => (
              <th key={c} scope="col" className="max-w-16 truncate px-1 pb-1 font-normal text-muted-foreground" title={c}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {correlation.values.map((row, i) => (
            <tr key={correlation.columns[i]}>
              <th scope="row" className="max-w-40 truncate pr-2 text-right font-normal text-muted-foreground" title={correlation.columns[i]}>
                {correlation.columns[i]}
              </th>
              {row.map((v, j) => (
                <td
                  key={j}
                  title={`${correlation.columns[i]} and ${correlation.columns[j]}: ${v === null ? "not defined" : v.toFixed(3)}`}
                  className={cn("h-7 min-w-11 rounded-[3px] text-center", (i === j || v === null) && "text-muted-foreground")}
                  style={
                    i === j || v === null
                      ? { background: "var(--muted)" }
                      : { background: `color-mix(in oklab, var(${v > 0 ? "--series-1" : "--series-2"}) ${Math.round(Math.abs(v) * 70)}%, var(--card))` }
                  }
                >
                  {v === null ? "–" : v.toFixed(n > 14 ? 1 : 2)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProfileTab({ path }: { path: string }) {
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const q = useCancellable();
  const load = React.useCallback(() => {
    setError(null);
    setProfile(null);
    q.run("profile", (id) => api.datasetProfile(path, id)).then(setProfile, setError);
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(load, [load]);
  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!profile) return <QueryWait label="Measuring every column…" onCancel={q.running ? q.cancel : undefined} />;
  const sampled = profile.profiledRows < profile.rowCount;
  return (
    <div className="nexis-content-enter nexis-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      {(sampled || profile.columnsTruncated) && (
        <p className="text-[11px] text-muted-foreground">
          {[
            sampled && `From a random sample of ${formatCount(profile.profiledRows)} of ${formatCount(profile.rowCount)} rows.`,
            profile.columnsTruncated && `The first ${profile.columns.length} columns.`,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-2">
        {profile.columns.map((c) => (
          <ColumnCard key={c.name} column={c} rows={profile.profiledRows} />
        ))}
      </div>
      {profile.correlation && (
        <div className="flex flex-col gap-1.5">
          <SectionLabel>Correlation</SectionLabel>
          <CorrelationMatrix correlation={profile.correlation} />
          <p className="px-1 text-[11px] text-muted-foreground">Pearson's r between numeric columns: 1 rises together, -1 opposite, 0 no straight-line relation.</p>
        </div>
      )}
    </div>
  );
}
