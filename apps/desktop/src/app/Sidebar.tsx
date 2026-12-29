import { SidebarNav, type SidebarNavSection } from "@nexis/design";
import type { WorkspaceId } from "@epoch/features/workspace/types";
import { useExperiments } from "@epoch/features/experiments/store";
import { LossLandscape } from "./LossLandscape";
import { type Location, type PageId, useApp } from "./store";

type NavId = PageId | `ws:${WorkspaceId}`;

function toId(l: Location): NavId {
  return l.kind === "page" ? l.page : `ws:${l.workspace}`;
}

function toLocation(id: NavId): Location {
  return id.startsWith("ws:") ? { kind: "workspace", workspace: id.slice(3) as WorkspaceId } : { kind: "page", page: id as PageId };
}

export function Sidebar() {
  const location = useApp((s) => s.location);
  const goTo = useApp((s) => s.goTo);
  const collapsed = useApp((s) => s.sidebarCollapsed);
  const project = useApp((s) => s.project);
  const runs = useExperiments((s) => s.runs.length);

  const sections: SidebarNavSection<NavId>[] = [
    {
      items: [
        { id: "overview", label: "Overview", icon: "home" },
        { id: "projects", label: "Projects", icon: "folder-open" },
      ],
    },
    {
      title: "Research",
      items: [
        { id: "ws:studio", label: "Studio", icon: "grid" },
        { id: "ws:data", label: "Datasets", icon: "database", meta: project?.datasets.length || undefined },
        { id: "ws:experiments", label: "Experiments", icon: "layers", meta: runs || undefined },
        { id: "ws:models", label: "Models", icon: "brain" },
        { id: "ws:config", label: "Configs", icon: "file-code", meta: project?.trainConfigs.length || undefined },
        { id: "pipelines", label: "Pipelines", icon: "nodes" },
      ],
    },
    { pin: "end", items: [{ id: "settings", label: "Settings", icon: "settings" }] },
  ];

  return (
    <SidebarNav<NavId>
      label="Epoch"
      sections={sections}
      value={toId(location)}
      onChange={(id) => goTo(toLocation(id))}
      collapsed={collapsed}
      className="epoch-sidebar border-r border-border/60"
      footer={collapsed ? undefined : <LossLandscape className="h-44" />}
    />
  );
}
