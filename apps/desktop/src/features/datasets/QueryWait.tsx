// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { Button } from "@nexis/design";
import { LoadingState } from "@epoch/components/states";

/** A query is running, and can be stopped. */
export function QueryWait({ label, onCancel }: { label: string; onCancel?: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2">
      <LoadingState label={label} className="h-auto min-h-0" />
      {onCancel && (
        <Button size="xs" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </div>
  );
}
