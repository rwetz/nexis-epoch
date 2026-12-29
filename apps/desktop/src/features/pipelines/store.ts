// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** The pipeline being edited. In a store, so leaving the page keeps it. */
import { create } from "zustand";
import type { Pipeline, PipelineStep } from "@epoch/types/backend";
import { serializePipeline } from "./steps";

/** `id` is only for React: steps move, and two can be identical. */
export type EditedStep = { id: number; step: PipelineStep };

interface PipelineStore {
  /** The project it belongs to. */
  root: string | null;
  source: string | null;
  steps: EditedStep[];
  target: string;
  /** Where it is saved, and that file's hash and content. */
  file: { path: string; hash: string; content: string } | null;
}

const EMPTY: PipelineStore = { root: null, source: null, steps: [], target: "", file: null };
export const usePipeline = create<PipelineStore>(() => EMPTY);

let nextId = 1;
export const edited = (step: PipelineStep): EditedStep => ({ id: nextId++, step });

export function resetPipeline(root: string | null): void {
  usePipeline.setState({ ...EMPTY, root });
}

export function currentPipeline(s: Pick<PipelineStore, "source" | "steps">): Pipeline | null {
  return s.source ? { source: s.source, steps: s.steps.map((e) => e.step) } : null;
}

/** There is work here that no file holds. */
export function isUnsaved(s: PipelineStore): boolean {
  const p = currentPipeline(s);
  if (!p) return false;
  return s.file ? serializePipeline(p) !== s.file.content : p.steps.length > 0;
}
