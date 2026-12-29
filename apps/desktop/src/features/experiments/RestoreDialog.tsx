// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Training again with a past run's settings: `requestRestore(run)` shows
 * what would change in the project's `train.toml`, and only its buttons
 * write the file. Running then goes through the usual confirmation.
 */
import * as React from "react";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  toast,
} from "@nexis/design";
import { create } from "zustand";
import { ErrorState, LoadingState, useAsync } from "@epoch/components/states";
import { requestRun } from "@epoch/features/jobs/RunDialog";
import { api } from "@epoch/lib/api";
import { errorMessage } from "@epoch/lib/ipc";
import type { IndexedRun } from "@epoch/types/backend";
import { runLabel } from "./store";

type Target = Pick<IndexedRun, "runDir" | "runId">;
const useRestore = create<{ run: Target | null }>(() => ({ run: null }));

export function requestRestore(run: Target): void {
  useRestore.setState({ run });
}

export function RestoreDialogHost() {
  const run = useRestore((s) => s.run);
  const close = () => useRestore.setState({ run: null });
  return (
    <Dialog open={run !== null} onOpenChange={(open) => !open && close()}>
      {run && <RestoreBody key={run.runDir} run={run} onClose={close} />}
    </Dialog>
  );
}

function RestoreBody({ run, onClose }: { run: Target; onClose(): void }) {
  const { state, reload } = useAsync(() => api.experimentRestoreConfig(run.runDir), [run.runDir]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const restored = state.status === "ready" ? state.data : null;
  const unchanged = restored?.changes.length === 0;

  const apply = async (thenRun: boolean) => {
    if (!restored) return;
    setSaving(true);
    setError(null);
    try {
      if (!unchanged) {
        await api.writeText(restored.path, restored.text, restored.hash);
        toast.success(`Saved ${restored.path}`, { description: `With the settings of ${runLabel(run)}.` });
      }
      onClose();
      if (thenRun) requestRun({ kind: "axon", config: restored.path }, "Train again with a past run's settings");
    } catch (e) {
      // Usually: the file changed since it was read. Show the new comparison.
      setError(errorMessage(e));
      reload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Train again like {runLabel(run)}</DialogTitle>
        <DialogDescription>
          {unchanged
            ? `${restored?.path} already has this run's settings.`
            : "These values in train.toml change to the ones this run trained with. Comments and everything else stay."}
        </DialogDescription>
      </DialogHeader>
      {state.status === "error" ? (
        <ErrorState error={state.error} onRetry={reload} />
      ) : !restored ? (
        <LoadingState label="Comparing settings…" />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {restored.changes.length > 0 && (
            <table className="w-full table-fixed border-collapse overflow-hidden text-xs tabular-nums">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1.5 font-medium">Setting</th>
                  <th className="py-1.5 font-medium">Now</th>
                  <th className="py-1.5 font-medium">In the run</th>
                </tr>
              </thead>
              <tbody>
                {restored.changes.map((c) => (
                  <tr key={c.key} className="border-t border-border/50">
                    <td className="truncate py-1.5 pr-3">{c.key}</td>
                    <td className="truncate py-1.5 pr-3 text-muted-foreground">{c.from ?? "not set"}</td>
                    <td className="truncate py-1.5 font-medium">{c.to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {restored.kept.length > 0 && (
            <p className="text-xs text-muted-foreground">
              The run didn't record {restored.kept.join(", ")}, so {restored.kept.length === 1 ? "it stays" : "they stay"} as in the file.
            </p>
          )}
          {error && (
            <Alert variant="destructive">
              <Icon name="alert-circle" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {!unchanged && (
          <Button variant="outline" disabled={!restored || saving} onClick={() => void apply(false)}>
            Save only
          </Button>
        )}
        <Button variant="brand" disabled={!restored || saving} onClick={() => void apply(true)}>
          <Icon name="play" /> {unchanged ? "Run…" : "Save and run…"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
