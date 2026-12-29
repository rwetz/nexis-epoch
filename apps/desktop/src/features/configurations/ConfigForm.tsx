/**
 * A schema-driven form over the TOML in the editor: the Nexis ML
 * `train.toml` catalogue, or a JSON Schema the project provides
 * (epoch-config `form`). The form holds no values of its own. It shows
 * what the backend reads out of the current text (`config_form`) and turns
 * each edit into new text through the format-preserving editor
 * (`config_field_set`), so the form and the source can't disagree.
 */
import * as React from "react";
import {
  Button,
  cn,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@nexis/design";
import type { FieldState, FormField, FormSchema, FormState } from "@epoch/types/backend";

export const fieldId = (f: Pick<FormField, "section" | "key">) => (f.section ? `${f.section}.${f.key}` : f.key);

/** The `#:schema` directive's target, if any (the backend re-reads it; this only decides when to look again). */
export function schemaDirective(text: string): string | null {
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    if (!t.startsWith("#")) break;
    const m = /^#:schema\s+(.+)$/.exec(t);
    if (m) return m[1].trim();
  }
  return null;
}

/** Fields to show for a section: the ones in the file, then (when asked) the rest. */
export function splitFields(fields: readonly FormField[], states: ReadonlyMap<string, FieldState>) {
  const present: FormField[] = [];
  const absent: FormField[] = [];
  for (const f of fields) (states.get(fieldId(f))?.present ? present : absent).push(f);
  return { present, absent };
}

type Props = {
  schema: FormSchema;
  state: FormState | null;
  note: string | null;
  /** Apply what the user typed (null removes the key). Resolves to an error message, or null on success. */
  onSet(field: FormField, input: string | null): Promise<string | null>;
  onReveal(line: number): void;
};

export function ConfigForm({ schema, state, note, onSet, onReveal }: Props) {
  const states = React.useMemo(() => new Map((state?.fields ?? []).map((f) => [f.id, f])), [state]);
  const readOnly = !state?.ok;
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const source = schema.source.kind === "builtin" ? "Built into Epoch" : schema.source.path;

  return (
    <div className="flex flex-col gap-3 px-2 py-2">
      <div className="flex flex-col gap-0.5 px-1">
        <span className="text-[12px] font-medium text-foreground">{schema.title}</span>
        <span className="truncate font-mono text-[10.5px] text-muted-foreground" title={source}>
          {source}
        </span>
        {schema.description && <p className="text-[11px] leading-relaxed text-muted-foreground">{schema.description}</p>}
      </div>
      {note && (
        <p className="flex gap-1.5 rounded-md bg-warning/10 px-2 py-1.5 text-[11px] text-warning">
          <Icon name="info" size="xs" className="mt-px shrink-0" /> {note}
        </p>
      )}
      {schema.sections.map((section) => {
        const { present, absent } = splitFields(section.fields, states);
        const open = expanded.has(section.key);
        const shown = open || present.length === 0 ? [...present, ...absent] : present;
        return (
          <section key={section.key || "(root)"} className="flex flex-col gap-1" aria-label={section.title}>
            <div className="flex items-baseline justify-between gap-2 px-1">
              <h3 className="text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase">
                {section.key ? `[${section.key}] ` : ""}
                <span className="normal-case tracking-normal">{section.title}</span>
              </h3>
              {present.length > 0 && absent.length > 0 && (
                <button
                  type="button"
                  className="shrink-0 text-[10.5px] text-muted-foreground hover:text-foreground"
                  aria-expanded={open}
                  onClick={() =>
                    setExpanded((s) => {
                      const n = new Set(s);
                      if (n.has(section.key)) n.delete(section.key);
                      else n.add(section.key);
                      return n;
                    })
                  }
                >
                  {open ? "Hide unset" : `${absent.length} more`}
                </button>
              )}
            </div>
            {section.description && <p className="px-1 text-[10.5px] leading-relaxed text-muted-foreground">{section.description}</p>}
            {shown.map((f) => (
              <FieldRow key={fieldId(f)} field={f} state={states.get(fieldId(f))} readOnly={readOnly} onSet={onSet} onReveal={onReveal} />
            ))}
          </section>
        );
      })}
      {(state?.otherKeys.length ?? 0) > 0 && (
        <section className="flex flex-col gap-1" aria-label="Other keys">
          <h3 className="px-1 text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase">Not in the schema</h3>
          <div className="flex flex-wrap gap-1 px-1">
            {state!.otherKeys.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => k.line && onReveal(k.line)}
                className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground hover:text-foreground"
                title={k.line ? `Line ${k.line}` : undefined}
              >
                {k.id}
              </button>
            ))}
          </div>
        </section>
      )}
      {schema.skipped.length > 0 && (
        <p className="px-1 text-[10.5px] leading-relaxed text-muted-foreground">
          Edit in the source: <span className="font-mono">{schema.skipped.join(", ")}</span> (types the form doesn't cover).
        </p>
      )}
    </div>
  );
}

function FieldLabel({ field }: { field: FormField }) {
  const label = <span className="truncate">{field.label}</span>;
  if (!field.help) return label;
  return (
    <HoverCard openDelay={300}>
      <HoverCardTrigger asChild>
        <span className="min-w-0 cursor-help truncate underline decoration-border decoration-dotted underline-offset-4">{field.label}</span>
      </HoverCardTrigger>
      <HoverCardContent side="left" className="w-72 text-[12px] leading-relaxed">
        <p className="mb-1 font-medium text-foreground">
          {field.label} <span className="font-mono text-[10.5px] text-muted-foreground">{fieldId(field)}</span>
        </p>
        <p className="text-muted-foreground">{field.help}</p>
        {field.default !== null && (
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Default <span className="font-mono text-foreground">{field.default}</span>
          </p>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}

function FieldRow({
  field,
  state,
  readOnly,
  onSet,
  onReveal,
}: {
  field: FormField;
  state: FieldState | undefined;
  readOnly: boolean;
  onSet: Props["onSet"];
  onReveal: Props["onReveal"];
}) {
  const [error, setError] = React.useState<string | null>(null);
  const present = state?.present ?? false;
  const apply = async (input: string | null) => {
    setError(await onSet(field, input));
  };
  const problem = error ?? state?.issue ?? null;

  return (
    <div className="flex flex-col gap-0.5 rounded-md px-1 py-0.5 hover:bg-muted/40">
      <div className="flex min-h-7 items-center gap-2 text-[12px]">
        <button
          type="button"
          disabled={!state?.line}
          onClick={() => state?.line && onReveal(state.line)}
          className="grid size-4 shrink-0 place-items-center text-muted-foreground disabled:opacity-0"
          aria-label={`Show ${fieldId(field)} in the source`}
          title={state?.line ? `Line ${state.line}` : undefined}
        >
          <Icon name="code" size={11} />
        </button>
        <span className={cn("flex min-w-0 flex-1", present ? "text-foreground" : "text-muted-foreground")}>
          <FieldLabel field={field} />
        </span>
        <FieldControl field={field} state={state} readOnly={readOnly} invalid={problem !== null} onCommit={(v) => void apply(v)} />
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn("shrink-0", !present && "invisible")}
          disabled={readOnly || !present}
          aria-label={`Remove ${fieldId(field)} (use the default)`}
          title="Remove from the file (use the default)"
          onClick={() => void apply(null)}
        >
          <Icon name="revert" size={11} />
        </Button>
      </div>
      {problem && <p className="pl-6 text-[10.5px] text-destructive">{problem}</p>}
    </div>
  );
}

function FieldControl({
  field,
  state,
  readOnly,
  invalid,
  onCommit,
}: {
  field: FormField;
  state: FieldState | undefined;
  readOnly: boolean;
  invalid: boolean;
  onCommit(input: string): void;
}) {
  const shown = state?.display ?? "";
  const input = field.input;
  const label = `${field.label} (${fieldId(field)})`;

  if (input.kind === "boolean") {
    return (
      <Switch
        size="sm"
        checked={shown === "true"}
        disabled={readOnly}
        aria-label={label}
        onCheckedChange={(v) => onCommit(v ? "true" : "false")}
      />
    );
  }
  if (input.kind === "enum") {
    // An off-list value in the file stays visible as itself.
    const options = shown && !input.options.includes(shown) ? [shown, ...input.options] : input.options;
    return (
      <Select value={shown || undefined} onValueChange={onCommit} disabled={readOnly}>
        <SelectTrigger size="sm" aria-label={label} aria-invalid={invalid} className="h-6 w-36 shrink-0 font-mono text-[11.5px]">
          <SelectValue placeholder={field.default ? `${field.default} (default)` : "not set"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o} className="font-mono text-[11.5px]">
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return <TextControl field={field} shown={shown} present={state?.present ?? false} readOnly={readOnly} invalid={invalid} label={label} onCommit={onCommit} />;
}

function TextControl({
  field,
  shown,
  present,
  readOnly,
  invalid,
  label,
  onCommit,
}: {
  field: FormField;
  shown: string;
  present: boolean;
  readOnly: boolean;
  invalid: boolean;
  label: string;
  onCommit(input: string): void;
}) {
  const [draft, setDraft] = React.useState(shown);
  React.useEffect(() => setDraft(shown), [shown]);
  const numeric = field.input.kind === "integer" || field.input.kind === "float";
  const list = field.input.kind === "integer_list" || field.input.kind === "string_list";
  const commit = () => {
    if (draft === shown) return;
    // Clearing an absent key's box means "leave it out", not "add an empty value".
    if (!present && draft.trim() === "") return;
    onCommit(draft);
  };
  return (
    <Input
      value={draft}
      disabled={readOnly}
      aria-label={label}
      aria-invalid={invalid}
      placeholder={field.default !== null ? `${field.default} (default)` : list ? "a, b, c" : "not set"}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(shown);
      }}
      className={cn("h-6 w-36 shrink-0 px-1.5 font-mono text-[11.5px]", numeric && "text-right tabular-nums", invalid && "border-destructive")}
    />
  );
}
