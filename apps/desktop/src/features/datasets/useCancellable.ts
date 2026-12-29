// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import * as React from "react";
import { api } from "@epoch/lib/api";
import { newQueryId } from "@epoch/lib/ipc";

/** A cancellable backend call: the id lets the Cancel button reach it. */
export function useCancellable() {
  const [running, setRunning] = React.useState<string | null>(null);
  const run = React.useCallback(async <T,>(prefix: string, call: (id: string) => Promise<T>): Promise<T> => {
    const id = newQueryId(prefix);
    setRunning(id);
    try {
      return await call(id);
    } finally {
      setRunning((r) => (r === id ? null : r));
    }
  }, []);
  const cancel = React.useCallback(() => {
    if (running) void api.queryCancel(running);
  }, [running]);
  return { running: running !== null, run, cancel };
}
