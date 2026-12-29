// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Pipelines on the frontend: what each kind of step is called and starts
 * as, and the `*.pipeline.json` file they are saved in. Pure, so it is
 * tested; the steps themselves run in epoch-data `pipeline`.
 */
import type { IconName } from "@nexis/design";
import type { Column, Pipeline, PipelineStep } from "@epoch/types/backend";

export type StepKind = PipelineStep["kind"];

type StepInfo = { label: string; description: string; icon: IconName; group: "Rows" | "Columns" | "Values" | "For training" };

export const STEPS: Record<StepKind, StepInfo> = {
  filter: { label: "Keep rows", description: "Rows where a condition is true", icon: "filter", group: "Rows" },
  drop_missing: { label: "Drop missing", description: "Rows with an empty value", icon: "remove-box", group: "Rows" },
  distinct: { label: "Remove duplicates", description: "Keep one of each identical row", icon: "copy", group: "Rows" },
  sort: { label: "Sort", description: "Order rows by a column", icon: "sort-asc", group: "Rows" },
  limit: { label: "First rows", description: "Keep only the first rows", icon: "arrow-up", group: "Rows" },
  sample: { label: "Sample", description: "A random share, the same each time", icon: "shuffle", group: "Rows" },
  select: { label: "Keep columns", description: "Drop every other column", icon: "columns", group: "Columns" },
  drop: { label: "Drop columns", description: "Remove columns", icon: "delete", group: "Columns" },
  rename: { label: "Rename", description: "Give a column another name", icon: "edit", group: "Columns" },
  derive: { label: "Compute", description: "A column from a formula", icon: "symbol-function", group: "Columns" },
  fill: { label: "Fill missing", description: "Replace empty values", icon: "brush", group: "Values" },
  scale: { label: "Scale", description: "Put numbers on a common scale", icon: "ruler", group: "Values" },
  split: { label: "Split", description: "Mark rows train, val or test", icon: "split-vertical", group: "For training" },
};

const NUMERIC = /^(U?(TINY|SMALL|BIG|HUGE)INT|U?INTEGER|FLOAT|DOUBLE|DECIMAL)/i;
export const isNumeric = (c: Column) => NUMERIC.test(c.dataType);

/** A step as it is added: already valid where the columns allow it. */
export function newStep(kind: StepKind, columns: readonly Column[]): PipelineStep {
  const first = columns[0]?.name ?? "";
  switch (kind) {
    case "filter":
      return { kind, expression: first ? `${quoted(first)} IS NOT NULL` : "" };
    case "select":
      return { kind, columns: columns.map((c) => c.name) };
    case "drop":
      return { kind, columns: [] };
    case "rename":
      return { kind, from: first, to: first };
    case "derive":
      return { kind, name: "new_column", expression: columns.find(isNumeric) ? `${quoted(columns.find(isNumeric)!.name)} * 2` : "1" };
    case "fill": {
      const c = columns.find(isNumeric) ?? columns[0];
      return { kind, column: c?.name ?? "", with: c && isNumeric(c) ? "median" : "mode", value: "" };
    }
    case "drop_missing":
      return { kind, columns: [] };
    case "distinct":
      return { kind };
    case "sort":
      return { kind, column: first, desc: false };
    case "limit":
      return { kind, rows: 1000 };
    case "sample":
      return { kind, percent: 10, seed: 42 };
    case "scale":
      return { kind, columns: columns.filter(isNumeric).map((c) => c.name), method: "standard" };
    case "split":
      return { kind, name: "split", val_percent: 20, test_percent: 0, seed: 42 };
  }
}

/** A column name as an expression needs it. */
export function quoted(name: string): string {
  return /^[a-z_][a-z0-9_]*$/i.test(name) ? name : `"${name.replaceAll('"', '""')}"`;
}

export const PIPELINE_SUFFIX = ".pipeline.json";
const VERSION = 1;

export function serializePipeline(p: Pipeline): string {
  return `${JSON.stringify({ epochPipeline: VERSION, source: p.source, steps: p.steps }, null, 2)}\n`;
}

type Shape = Record<string, "string" | "number" | "boolean" | "strings">;
const FIELDS: Record<StepKind, Shape> = {
  filter: { expression: "string" },
  select: { columns: "strings" },
  drop: { columns: "strings" },
  rename: { from: "string", to: "string" },
  derive: { name: "string", expression: "string" },
  fill: { column: "string", with: "string", value: "string" },
  drop_missing: { columns: "strings" },
  distinct: {},
  sort: { column: "string", desc: "boolean" },
  limit: { rows: "number" },
  sample: { percent: "number", seed: "number" },
  scale: { columns: "strings", method: "string" },
  split: { name: "string", val_percent: "number", test_percent: "number", seed: "number" },
};
const CHOICES: Record<string, readonly string[]> = { with: ["value", "mean", "median", "mode"], method: ["standard", "min_max"] };

/** Read a pipeline file. Throws a message for the user when it isn't one. */
export function parsePipeline(text: string): Pipeline {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("This file isn't valid JSON.");
  }
  const p = raw as { epochPipeline?: unknown; source?: unknown; steps?: unknown };
  if (typeof p !== "object" || p === null || typeof p.source !== "string" || !Array.isArray(p.steps)) throw new Error("This isn't an Epoch pipeline.");
  if (p.epochPipeline !== VERSION) throw new Error("This pipeline was saved by a newer version of Epoch.");
  const steps = p.steps.map((step, i) => {
    const s = step as Record<string, unknown> | null;
    const shape = s && typeof s.kind === "string" && Object.hasOwn(FIELDS, s.kind) ? FIELDS[s.kind as StepKind] : null;
    const ok =
      s &&
      shape &&
      Object.entries(shape).every(([field, type]) => {
        const v = s[field];
        if (field in CHOICES && !CHOICES[field].includes(v as string)) return false;
        return type === "strings" ? Array.isArray(v) && v.every((x) => typeof x === "string") : typeof v === type;
      });
    if (!ok) throw new Error(`Step ${i + 1} of this pipeline can't be read.`);
    return Object.fromEntries(["kind", ...Object.keys(shape)].map((k) => [k, s[k]])) as PipelineStep;
  });
  return { source: p.source, steps };
}

/** Which step an error from the backend is about ("Step 3: …"), from 0. */
export function errorStep(message: string): { step: number | null; text: string } {
  const m = /^Step (\d+): ([\s\S]*)$/.exec(message);
  return m ? { step: Number(m[1]) - 1, text: m[2] } : { step: null, text: message };
}

/** "data/shop.db::orders" → "data/orders-prepared.parquet". */
export function defaultTarget(source: string): string {
  const [file, table] = source.split("::");
  const cut = file.lastIndexOf("/") + 1;
  const name = (table ?? file.slice(cut).replace(/\.[^.]+$/, "")).replace(/[^\w.-]+/g, "_");
  return `${file.slice(0, cut)}${name}-prepared.parquet`;
}
