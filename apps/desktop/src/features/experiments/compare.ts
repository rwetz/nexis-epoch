// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Comparing runs: their settings side by side, the axes of a parallel
 * coordinates plot, and grouping a list of them. Pure, so it is tested.
 */
import type { IndexedRun } from "@epoch/types/backend";

export type Setting = string | number | boolean;

/** Written by the engine from the data, not chosen by the user. */
const NOT_SETTINGS = new Set(["derived"]);

/** A run's `config.json` as `train.lr` → value. Lists become text. */
export function flattenConfig(config: unknown): Record<string, Setting> {
  const out: Record<string, Setting> = {};
  const visit = (value: unknown, path: string) => {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[path] = value;
    else if (Array.isArray(value)) out[path] = value.every((v) => typeof v !== "object") ? value.join(", ") : JSON.stringify(value);
    else if (typeof value === "object" && value !== null)
      for (const [k, v] of Object.entries(value)) if (path !== "" || !NOT_SETTINGS.has(k)) visit(v, path ? `${path}.${k}` : k);
  };
  visit(config, "");
  return out;
}

export type SettingRow = { key: string; values: (Setting | undefined)[]; differs: boolean };

/** Every setting any of the configs has, one value per config. */
export function settingRows(configs: readonly Record<string, Setting>[]): SettingRow[] {
  const keys = [...new Set(configs.flatMap((c) => Object.keys(c)))].sort();
  return keys.map((key) => {
    const values = configs.map((c) => c[key]);
    return { key, values, differs: values.some((v) => v !== values[0]) };
  });
}

/** Whether a smaller value of this metric is the better one; null: neither. */
export function lowerIsBetter(metric: string): boolean | null {
  if (/loss|perplexity|error|rmse|mae|mse/i.test(metric)) return true;
  if (/acc|f1|auc|precision|recall|r2/i.test(metric)) return false;
  return null;
}

export type MetricRow = { name: string; values: (number | null)[]; best: number[] };

/** Final values per metric, and which runs have the best one (none when all tie). */
export function metricRows(runs: readonly IndexedRun[]): MetricRow[] {
  const names = [...new Set(runs.flatMap((r) => Object.keys(r.metrics)))].sort();
  return names.map((name) => {
    const values = runs.map((r) => r.metrics[name]?.last ?? null);
    const known = values.filter((v): v is number => v !== null);
    const lower = lowerIsBetter(name);
    if (lower === null || known.length < 2) return { name, values, best: [] };
    const top = lower ? Math.min(...known) : Math.max(...known);
    const best = values.flatMap((v, i) => (v === top ? [i] : []));
    return { name, values, best: best.length === known.length ? [] : best };
  });
}

export type Axis = {
  key: string;
  /** Tick labels with their position, 0 (bottom) to 1 (top). */
  ticks: { label: string; at: number }[];
  /** Each run's position, or null when it has no value here. */
  positions: (number | null)[];
  log: boolean;
};

function numericAxis(key: string, values: (number | null)[], format: (v: number) => string): Axis | null {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (known.length === 0) return null;
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  if (lo === hi) return null;
  // Learning rates and losses span decades; a straight scale would pile
  // every run onto one end.
  const log = lo > 0 && hi / lo >= 50;
  const scale = (v: number) => (log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo));
  const middle = log ? Math.sqrt(lo * hi) : (lo + hi) / 2;
  return {
    key,
    log,
    ticks: [
      { label: format(lo), at: 0 },
      { label: format(middle), at: 0.5 },
      { label: format(hi), at: 1 },
    ],
    positions: values.map((v) => (v === null || !Number.isFinite(v) ? null : scale(v))),
  };
}

function categoryAxis(key: string, values: (Setting | undefined)[]): Axis | null {
  const labels = [...new Set(values.filter((v) => v !== undefined).map(String))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (labels.length < 2) return null;
  const at = (l: string) => labels.indexOf(l) / (labels.length - 1);
  return {
    key,
    log: false,
    ticks: labels.length <= 8 ? labels.map((label) => ({ label, at: at(label) })) : [],
    positions: values.map((v) => (v === undefined ? null : at(String(v)))),
  };
}

/** Settings that vary between the runs, then their final metrics. */
export function parallelAxes(
  runs: readonly IndexedRun[],
  configs: readonly Record<string, Setting>[],
  format: (v: number) => string = String,
): Axis[] {
  const settings = settingRows(configs)
    .filter((r) => r.differs)
    .map((r) =>
      r.values.every((v) => v === undefined || typeof v === "number")
        ? numericAxis(
            r.key,
            r.values.map((v) => (typeof v === "number" ? v : null)),
            format,
          )
        : categoryAxis(r.key, r.values),
    );
  const metrics = metricRows(runs).map((m) => numericAxis(m.name, m.values, format));
  return [...settings, ...metrics].filter((a): a is Axis => a !== null);
}

export type GroupBy = "none" | "name" | "status" | "tag" | "project" | "day";
export type RunGroup = { key: string; runs: IndexedRun[] };

/** Runs in their given order, split by `by`. A run with two tags is in both. */
export function groupRuns(runs: readonly IndexedRun[], by: GroupBy, statusLabel: (s: string) => string = (s) => s): RunGroup[] {
  if (by === "none") return [{ key: "", runs: [...runs] }];
  const keys = (r: IndexedRun): string[] => {
    switch (by) {
      case "name":
        return [r.name ?? "Unnamed"];
      case "status":
        return [statusLabel(r.status)];
      case "tag":
        return r.tags.length ? r.tags : ["No tag"];
      case "project":
        return [r.projectDir.split(/[\\/]/).pop() || r.projectDir];
      case "day":
        return [/^\d{4}-\d{2}-\d{2}/.exec(r.runId)?.[0] ?? "No date"];
    }
  };
  const groups = new Map<string, IndexedRun[]>();
  for (const r of runs) for (const k of keys(r)) groups.set(k, [...(groups.get(k) ?? []), r]);
  return [...groups].map(([key, runs]) => ({ key, runs }));
}
