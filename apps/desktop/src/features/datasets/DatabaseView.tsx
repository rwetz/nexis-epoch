// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { Button, Icon } from "@nexis/design";
import { EmptyState, ErrorState, LoadingState, useAsync } from "@epoch/components/states";
import { api } from "@epoch/lib/api";
import { basename } from "@epoch/lib/fileIcons";
import { formatCount } from "@epoch/lib/format";

/** A SQLite file: choose the table to open. */
export function DatabaseView({ path, onOpen }: { path: string; onOpen(dataset: string): void }) {
  const { state, reload } = useAsync(() => api.datasetTables(path), [path]);
  if (state.status === "error") return <ErrorState error={state.error} onRetry={reload} title="Couldn't read this database" />;
  if (state.status !== "ready") return <LoadingState label={`Reading ${basename(path)}…`} />;
  return (
    <EmptyState
      icon="database"
      title={basename(path)}
      description={state.data.length ? "Choose a table. The file is only read." : "This database has no tables."}
      action={
        state.data.length > 0 && (
          <div className="nexis-scrollbar flex max-h-72 w-full max-w-80 flex-col gap-0.5 overflow-y-auto">
            {state.data.map((t) => (
              <Button key={t.name} size="sm" variant="ghost" className="justify-start text-xs" onClick={() => onOpen(`${path}::${t.name}`)}>
                <Icon name={t.kind === "view" ? "visible" : "table"} />
                <span className="truncate">{t.name}</span>
                <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">{formatCount(t.rows)} rows</span>
              </Button>
            ))}
          </div>
        )
      }
    />
  );
}
