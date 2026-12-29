// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** The controls of one pipeline step. */
import type * as React from "react";
import { cn, Input, NumberInput, Segmented, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@nexis/design";
import type { Column, PipelineStep } from "@epoch/types/backend";
import { isNumeric } from "./steps";

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-20 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange(v: T): void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger size="sm" className="h-7 min-w-0 flex-1 text-xs" aria-label={label}>
        <SelectValue placeholder="Choose" />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id} className="text-xs">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const names = (columns: readonly Column[]) => columns.map((c) => ({ id: c.name, label: c.name }));

/** Columns as toggles. One that no longer exists stays, so it can be removed. */
function ColumnToggles({ columns, chosen, onChange }: { columns: readonly Column[]; chosen: readonly string[]; onChange(c: string[]): void }) {
  const all = [...columns.map((c) => c.name), ...chosen.filter((n) => !columns.some((c) => c.name === n))];
  return (
    <div className="nexis-scrollbar flex max-h-36 flex-wrap gap-1 overflow-y-auto">
      {all.map((name) => {
        const on = chosen.includes(name);
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? chosen.filter((c) => c !== name) : all.filter((c) => c === name || chosen.includes(c)))}
            className={cn(
              "max-w-full truncate rounded-md border px-2 py-1 text-[11px]",
              on ? "border-foreground/30 bg-muted font-medium text-foreground" : "border-border/60 text-muted-foreground hover:text-foreground",
              !columns.some((c) => c.name === name) && "border-dashed",
            )}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}

function Expression({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) {
  return (
    <Input value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} spellCheck={false} className="h-7 min-w-0 flex-1 font-mono text-xs md:text-xs" />
  );
}

function Percent({ value, onChange, label }: { value: number; onChange(v: number): void; label: string }) {
  return <NumberInput value={value} onChange={onChange} min={0} max={100} suffix="%" aria-label={label} className="h-7 w-28 text-xs" />;
}

function Seed({ value, onChange }: { value: number; onChange(v: number): void }) {
  return (
    <Labelled label="Seed">
      <NumberInput value={value} onChange={onChange} min={0} max={1_000_000} aria-label="Seed" className="h-7 w-28 text-xs" />
    </Labelled>
  );
}

export function StepFields({ step, columns, onChange }: { step: PipelineStep; columns: readonly Column[]; onChange(s: PipelineStep): void }) {
  switch (step.kind) {
    case "filter":
      return <Expression label="Condition" value={step.expression} onChange={(expression) => onChange({ ...step, expression })} />;
    case "derive":
      return (
        <div className="flex flex-col gap-1.5">
          <Labelled label="Column">
            <Input value={step.name} onChange={(e) => onChange({ ...step, name: e.target.value })} aria-label="Column name" className="h-7 min-w-0 flex-1 text-xs md:text-xs" />
          </Labelled>
          <Labelled label="Formula">
            <Expression label="Formula" value={step.expression} onChange={(expression) => onChange({ ...step, expression })} />
          </Labelled>
        </div>
      );
    case "select":
    case "drop":
      return <ColumnToggles columns={columns} chosen={step.columns} onChange={(c) => onChange({ ...step, columns: c })} />;
    case "drop_missing":
      return (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] text-muted-foreground">{step.columns.length ? "Checks these columns:" : "Checks every column. Choose some to check only those."}</p>
          <ColumnToggles columns={columns} chosen={step.columns} onChange={(c) => onChange({ ...step, columns: c })} />
        </div>
      );
    case "rename":
      return (
        <div className="flex flex-col gap-1.5">
          <Labelled label="Column">
            <Choice label="Column to rename" value={step.from} options={names(columns)} onChange={(from) => onChange({ ...step, from })} />
          </Labelled>
          <Labelled label="New name">
            <Input value={step.to} onChange={(e) => onChange({ ...step, to: e.target.value })} aria-label="New name" className="h-7 min-w-0 flex-1 text-xs md:text-xs" />
          </Labelled>
        </div>
      );
    case "fill": {
      const column = columns.find((c) => c.name === step.column);
      const numeric = column ? isNumeric(column) : true;
      return (
        <div className="flex flex-col gap-1.5">
          <Labelled label="Column">
            <Choice
              label="Column to fill"
              value={step.column}
              options={names(columns)}
              onChange={(name) => {
                const c = columns.find((x) => x.name === name);
                const averages = step.with === "mean" || step.with === "median";
                onChange({ ...step, column: name, with: averages && c && !isNumeric(c) ? "mode" : step.with });
              }}
            />
          </Labelled>
          <Labelled label="With">
            <Choice
              label="Fill with"
              value={step.with}
              options={[
                ...(numeric
                  ? [
                      { id: "median" as const, label: "The median" },
                      { id: "mean" as const, label: "The mean" },
                    ]
                  : []),
                { id: "mode", label: "The most common value" },
                { id: "value", label: "A value" },
              ]}
              onChange={(v) => onChange({ ...step, with: v })}
            />
          </Labelled>
          {step.with === "value" && (
            <Labelled label="Value">
              <Input value={step.value} onChange={(e) => onChange({ ...step, value: e.target.value })} aria-label="Value to fill with" className="h-7 min-w-0 flex-1 text-xs md:text-xs" />
            </Labelled>
          )}
        </div>
      );
    }
    case "sort":
      return (
        <div className="flex items-center gap-2">
          <Choice label="Sort by" value={step.column} options={names(columns)} onChange={(column) => onChange({ ...step, column })} />
          <Choice
            label="Direction"
            value={step.desc ? "desc" : "asc"}
            options={[
              { id: "asc", label: "Smallest first" },
              { id: "desc", label: "Largest first" },
            ]}
            onChange={(v) => onChange({ ...step, desc: v === "desc" })}
          />
        </div>
      );
    case "limit":
      return (
        <Labelled label="Rows">
          <NumberInput value={step.rows} onChange={(rows) => onChange({ ...step, rows })} min={1} max={1_000_000_000} step={100} aria-label="Rows" className="h-7 w-36 text-xs" />
        </Labelled>
      );
    case "sample":
      return (
        <div className="flex flex-col gap-1.5">
          <Labelled label="Share">
            <Percent label="Share of rows" value={step.percent} onChange={(percent) => onChange({ ...step, percent })} />
          </Labelled>
          <Seed value={step.seed} onChange={(seed) => onChange({ ...step, seed })} />
        </div>
      );
    case "scale":
      return (
        <div className="flex flex-col gap-2">
          <Segmented
            label="Scale to"
            value={step.method}
            onChange={(method) => onChange({ ...step, method })}
            segments={[
              { id: "standard", label: "Mean 0, spread 1" },
              { id: "min_max", label: "0 to 1" },
            ]}
          />
          <ColumnToggles columns={columns.filter(isNumeric)} chosen={step.columns} onChange={(c) => onChange({ ...step, columns: c })} />
        </div>
      );
    case "split":
      return (
        <div className="flex flex-col gap-1.5">
          <Labelled label="Column">
            <Input value={step.name} onChange={(e) => onChange({ ...step, name: e.target.value })} aria-label="Split column name" className="h-7 min-w-0 flex-1 text-xs md:text-xs" />
          </Labelled>
          <Labelled label="Validation">
            <Percent label="Validation share" value={step.val_percent} onChange={(v) => onChange({ ...step, val_percent: v })} />
          </Labelled>
          <Labelled label="Test">
            <Percent label="Test share" value={step.test_percent} onChange={(v) => onChange({ ...step, test_percent: v })} />
          </Labelled>
          <Seed value={step.seed} onChange={(seed) => onChange({ ...step, seed })} />
        </div>
      );
    case "distinct":
      return null;
  }
}
