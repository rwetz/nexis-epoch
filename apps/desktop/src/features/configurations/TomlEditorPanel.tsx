import * as React from "react";
import { Badge, Button, cn, Icon, Segmented, toast } from "@nexis/design";
import { confirmAction } from "@epoch/components/confirm";
import { CodeEditor, type CodeEditorHandle } from "@epoch/components/editor/CodeEditor";
import { PanelToolbar, ToolbarButton, ToolbarTitle } from "@epoch/components/PanelToolbar";
import { EmptyState, ErrorState, LoadingState } from "@epoch/components/states";
import { useApp } from "@epoch/app/store";
import { usePanel } from "@epoch/features/workspace/panel-context";
import { definePanel, stringParams } from "@epoch/features/workspace/registry";
import { api } from "@epoch/lib/api";
import { basename } from "@epoch/lib/fileIcons";
import { BackendError, errorMessage } from "@epoch/lib/ipc";
import type { FormField, FormState, ParseReport, ScalarValue, SchemaLookup, TomlNode } from "@epoch/types/backend";
import { ConfigForm, schemaDirective } from "./ConfigForm";
import { TomlInspector } from "./TomlInspector";

type Loaded = { savedText: string; hash: string };

function TomlEditor() {
  const panel = usePanel("toml-editor");
  const path = panel.params.path;
  if (!path) return <ConfigPicker onPick={(p) => panel.setParams({ path: p })} />;
  return <TomlFile key={path} path={path} />;
}

function ConfigPicker({ onPick }: { onPick(path: string): void }) {
  const project = useApp((s) => s.project);
  if (!project) return <EmptyState icon="settings" title="No project open" description="Open a project to edit its configuration." />;
  const files = [...new Set([...project.trainConfigs, ...(project.hasPyproject ? ["pyproject.toml"] : [])])];
  return (
    <EmptyState
      icon="settings"
      title="Open a TOML file"
      description={files.length ? "Configuration files found in this project:" : "No train.toml or pyproject.toml found. Open any .toml from the project explorer."}
      action={
        files.length > 0 && (
          <div className="flex w-full max-w-72 flex-col gap-1">
            {files.slice(0, 12).map((f) => (
              <Button key={f} size="sm" variant="ghost" className="justify-start font-mono text-xs" onClick={() => onPick(f)}>
                <Icon name="settings" /> <span className="truncate">{f}</span>
              </Button>
            ))}
          </div>
        )
      }
    />
  );
}

function TomlFile({ path }: { path: string }) {
  const panel = usePanel("toml-editor");
  const editor = React.useRef<CodeEditorHandle>(null);
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const [loadError, setLoadError] = React.useState<unknown>(null);
  const [text, setText] = React.useState("");
  const [report, setReport] = React.useState<ParseReport | null>(null);
  // The last tree that parsed, shown (read-only) while the text is broken.
  const [lastTree, setLastTree] = React.useState<TomlNode[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [showInspector, setShowInspector] = React.useState(true);
  const [lookup, setLookup] = React.useState<SchemaLookup | null>(null);
  const [formState, setFormState] = React.useState<FormState | null>(null);
  const [view, setView] = React.useState<"form" | "structure">("form");
  // Latest text, for form edits that resolve after more typing.
  const textRef = React.useRef(text);
  textRef.current = text;

  const load = React.useCallback(async () => {
    setLoadError(null);
    try {
      const file = await api.readText(path);
      setLoaded({ savedText: file.content, hash: file.hash });
      setText(file.content);
    } catch (e) {
      setLoadError(e);
    }
  }, [path]);
  React.useEffect(() => void load(), [load]);

  // Validate as the user types (the parse is cheap and pure).
  React.useEffect(() => {
    if (!loaded) return;
    const id = setTimeout(() => {
      api.tomlParse(text).then((r) => {
        setReport(r);
        if (r.ok) setLastTree(r.tree);
      }, () => {});
    }, 150);
    return () => clearTimeout(id);
  }, [text, loaded]);

  // Which form this file gets; looked up again when its #:schema line changes.
  const directive = loaded ? schemaDirective(text) : null;
  React.useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    api.configSchema(path, textRef.current).then(
      (l) => !cancelled && setLookup(l),
      () => !cancelled && setLookup(null),
    );
    return () => {
      cancelled = true;
    };
  }, [path, directive, loaded !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  // The form's values come from the text, re-read as it changes.
  const schema = lookup?.schema ?? null;
  React.useEffect(() => {
    if (!schema) {
      setFormState(null);
      return;
    }
    const id = setTimeout(() => {
      api.configForm(text, schema).then(setFormState, () => {});
    }, 150);
    return () => clearTimeout(id);
  }, [text, schema]);

  const dirty = loaded !== null && text !== loaded.savedText;
  React.useEffect(() => panel.setDirty(dirty), [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  React.useEffect(() => {
    panel.setCloseGuard(async () =>
      !dirtyRef.current ||
      confirmAction({ title: `Discard changes to ${basename(path)}?`, description: "Your edits have not been saved.", confirmLabel: "Discard", destructive: true }),
    );
    return () => panel.setCloseGuard(null);
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = React.useCallback(
    async (force = false) => {
      if (!loaded || saving) return;
      setSaving(true);
      try {
        const file = await api.writeText(path, text, force ? null : loaded.hash);
        setLoaded({ savedText: file.content, hash: file.hash });
        toast.success(`Saved ${basename(path)}`);
      } catch (e) {
        if (e instanceof BackendError && e.code === "conflict") {
          const overwrite = await confirmAction({
            title: `${basename(path)} changed on disk`,
            description: "Another program modified the file after you opened it. Overwrite it with your version, or cancel and reload to see theirs.",
            confirmLabel: "Overwrite",
            destructive: true,
          });
          if (overwrite) {
            setSaving(false);
            return save(true);
          }
        } else {
          toast.error("Couldn't save", { description: errorMessage(e) });
        }
      } finally {
        setSaving(false);
      }
    },
    [loaded, saving, path, text],
  );

  const reload = async () => {
    if (dirty && !(await confirmAction({ title: "Reload from disk?", description: "Your unsaved edits will be lost.", confirmLabel: "Reload", destructive: true }))) return;
    await load();
  };

  const edit = async (node: TomlNode, value: ScalarValue) => {
    try {
      setText(await api.tomlSetValue(text, node.path, value));
    } catch (e) {
      toast.error("Couldn't change the value", { description: errorMessage(e) });
    }
  };

  const setField = async (field: FormField, input: string | null): Promise<string | null> => {
    try {
      setText(await api.configFieldSet(textRef.current, field, input));
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  };

  if (loadError) return <ErrorState error={loadError} onRetry={() => void load()} />;
  if (!loaded) return <LoadingState label={`Opening ${basename(path)}…`} />;

  const errors = report?.diagnostics.length ?? 0;
  return (
    <>
      <PanelToolbar>
        <ToolbarTitle icon="settings">
          <span title={path}>{path}</span>
        </ToolbarTitle>
        {report && (
          <Badge variant={report.ok ? "success" : "destructive"} className="h-5 shrink-0 gap-1 px-1.5 text-[10.5px]">
            <Icon name={report.ok ? "check" : "alert-circle"} size={10} />
            {report.ok ? "Valid TOML" : `${errors} error${errors === 1 ? "" : "s"}`}
          </Badge>
        )}
        <span className="flex-1" />
        <ToolbarButton icon="refresh" label="Reload from disk" onClick={() => void reload()} />
        <ToolbarButton icon="outline" label={schema ? "Form and structure" : "Structure"} active={showInspector} onClick={() => setShowInspector((s) => !s)} />
        <Button size="xs" variant={dirty ? "brand" : "ghost"} disabled={!dirty || saving} onClick={() => void save()}>
          <Icon name="save" /> {saving ? "Saving…" : "Save"}
        </Button>
      </PanelToolbar>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <CodeEditor
            ref={editor}
            label={`Editing ${path}`}
            language="toml"
            value={text}
            onChange={setText}
            onSave={() => void save()}
            diagnostics={report?.diagnostics}
          />
          {report && !report.ok && (
            <button
              type="button"
              onClick={() => editor.current?.goToLine(report.diagnostics[0].line)}
              className="flex shrink-0 items-center gap-2 border-t border-border/60 bg-destructive/8 px-3 py-1.5 text-left text-[11.5px] text-destructive"
            >
              <Icon name="alert-circle" size="xs" />
              <span className="font-mono">
                {report.diagnostics[0].line}:{report.diagnostics[0].column}
              </span>
              <span className="truncate">{report.diagnostics[0].message}</span>
            </button>
          )}
        </div>
        {showInspector && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-border/60 bg-sidebar/30">
            <div className="flex h-8 shrink-0 items-center justify-between gap-2 px-2 text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase">
              {schema ? (
                <Segmented
                  label="Side view"
                  size="sm"
                  value={view}
                  onChange={setView}
                  className="normal-case tracking-normal"
                  segments={[
                    { id: "form", label: "Form" },
                    { id: "structure", label: "Structure" },
                  ]}
                />
              ) : (
                <span className="px-1">Structure</span>
              )}
              {report && !report.ok && <span className="normal-case tracking-normal">read-only until fixed</span>}
            </div>
            <div className={cn("nexis-scrollbar min-h-0 flex-1 overflow-y-auto px-1", report && !report.ok && "opacity-60")}>
              {schema && view === "form" ? (
                <ConfigForm schema={schema} state={formState} note={lookup?.note ?? null} onSet={setField} onReveal={(l) => editor.current?.goToLine(l)} />
              ) : lastTree.length === 0 ? (
                <p className="px-3 py-4 text-xs text-muted-foreground">{report?.ok ? "The document is empty." : "Waiting for a valid document."}</p>
              ) : (
                <TomlInspector tree={lastTree} editable={!!report?.ok} onEdit={(n, v) => void edit(n, v)} onReveal={(l) => editor.current?.goToLine(l)} />
              )}
            </div>
            <p className="shrink-0 border-t border-border/60 px-3 py-2 text-[10.5px] leading-relaxed text-muted-foreground">
              Value edits keep comments and layout. The edited value itself is re-written in standard form (e.g. <span className="font-mono">1_000</span> → <span className="font-mono">1000</span>).
            </p>
          </aside>
        )}
      </div>
    </>
  );
}

export const tomlEditorPanel = definePanel({
  type: "toml-editor",
  title: "Configuration",
  icon: "file-code",
  description: "Edit TOML with validation, a structured view and format-preserving value edits.",
  component: TomlEditor,
  parseParams: (raw) => stringParams(raw, ["path"] as const),
  tabTitle: (p) => (p.path ? basename(p.path) : null),
  placement: "stage",
  maturity: "partial",
  limitations: "Forms for Nexis ML train.toml and for JSON Schemas a project provides (#:schema or <name>.schema.json); other files are edited generically.",
});
