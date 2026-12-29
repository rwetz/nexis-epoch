// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What a run started from Epoch ran with: code, interpreter, packages, computer. */
import * as React from "react";
import { Button, PropertyList, SectionLabel } from "@nexis/design";
import { useAsync } from "@epoch/components/states";
import { api } from "@epoch/lib/api";
import { formatBytes, formatCount } from "@epoch/lib/format";

export function RunEnvironment({ runDir }: { runDir: string }) {
  const { state } = useAsync(() => api.experimentMetadata(runDir), [runDir]);
  const [open, setOpen] = React.useState(false);
  // Extra information: a failure to read it isn't worth an error here.
  if (state.status !== "ready") return null;
  const m = state.data;
  if (!m) {
    return (
      <div className="flex flex-col gap-1">
        <SectionLabel>Ran with</SectionLabel>
        <p className="px-1 text-xs text-muted-foreground">Not recorded. Runs you start from Epoch keep their git commit, packages and hardware here.</p>
      </div>
    );
  }
  const { environment: env, hardware } = m;
  const git = env.git;
  const changed = git?.changedFiles;
  return (
    <div className="flex flex-col gap-1">
      <SectionLabel>Ran with</SectionLabel>
      <PropertyList
        items={[
          {
            label: "Commit",
            value: git
              ? [git.commit.slice(0, 10), git.branch, changed ? `${formatCount(changed)} uncommitted ${changed === 1 ? "change" : "changes"}` : null].filter(Boolean).join(" · ")
              : "Not a git repository",
          },
          { label: "Program", value: env.program },
          ...(env.pythonVersion ? [{ label: "Python", value: env.pythonVersion }] : []),
          { label: "Processor", value: `${hardware.cpu} · ${hardware.cpuCount} threads` },
          { label: "Memory", value: formatBytes(hardware.memoryMb * 1024 * 1024) },
          ...(hardware.gpus.length ? [{ label: "Graphics", value: hardware.gpus.join(", ") }] : []),
          { label: "System", value: hardware.os },
        ]}
      />
      {env.packages.length > 0 && (
        <>
          <Button size="xs" variant="ghost" className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show"} {formatCount(env.packages.length)} packages
          </Button>
          {open && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-0.5 px-1 text-[11px]">
              {env.packages.map((p) => (
                <li key={p.name} className="flex gap-2">
                  <span className="truncate">{p.name}</span>
                  <span className="ml-auto text-muted-foreground tabular-nums">{p.version}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
