import { useState } from "react";
import { useQuery } from "convex/react";
import { Link, NavLink, useParams } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import {
  Bot,
  Brain,
  Coffee,
  CreditCard,
  FileText,
  FolderKanban,
  Plus,
  Presentation,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import BrandMark from "@/components/brand-mark.tsx";
import ThemeToggle from "@/components/theme-toggle.tsx";
import CreateAgentDialog from "@/components/create-agent-dialog.tsx";
import { AGENT_NAV, SUPPORT_ITEM } from "@/lib/agent-nav.ts";
import { useAuth } from "@/hooks/use-auth.ts";
import WorkspaceSwitcher from "./workspace-switcher.tsx";
import AgentSwitcher from "./agent-switcher.tsx";

const NAV_GROUPS = [
  {
    label: "The Office",
    links: [
      { to: "", label: "Agents Roster", icon: Bot },
      { to: "/rooms", label: "Project Suites", icon: FolderKanban },
      { to: "/meeting", label: "Meeting Room", icon: Presentation },
      { to: "/lounge", label: "The Lounge", icon: Coffee },
    ],
  },
  {
    label: "Company Brain",
    links: [
      { to: "/knowledge", label: "Knowledge & Memory", icon: Brain },
      { to: "/sops", label: "Playbooks & SOPs", icon: FileText },
      { to: "/rules", label: "Rules & Guardrails", icon: ShieldAlert },
      { to: "/governance", label: "Governance & Checks", icon: ShieldCheck },
    ],
  },
  {
    label: "Workspace & Access",
    links: [
      { to: "/members", label: "Team & Access", icon: UserPlus },
      { to: "/settings", label: "Settings", icon: SlidersHorizontal },
      { to: "/billing", label: "Billing & Usage", icon: CreditCard },
    ],
  },
];

export default function WorkspaceSidebar() {
  const { workspaceId, agentId, roomId } = useParams();
  const { user } = useAuth();
  const { setOpenMobile } = useSidebar();
  const [creating, setCreating] = useState(false);
  const wsId = workspaceId as Id<"workspaces">;
  const rId = roomId as Id<"rooms"> | undefined;
  const projectRoom = useQuery(api.rooms.get, rId && agentId ? { roomId: rId } : "skip");
  const closeMobile = () => setOpenMobile(false);

  return (
    <Sidebar>
      <SidebarHeader className="gap-3 px-3 pt-4">
        <Link to="/" className="px-1">
          <BrandMark />
        </Link>
        <WorkspaceSwitcher workspaceId={wsId} />
      </SidebarHeader>

      <SidebarContent>
        {agentId ? (
          <>
            <div className="px-3 pt-1">
              <AgentSwitcher
                workspaceId={wsId}
                agentId={agentId as Id<"agents">}
                roomId={rId}
              />
            </div>
            {AGENT_NAV.map((group) => {
              const isProjectBuildGroup = Boolean(rId) && group.label === "Build";
              return (
              <SidebarGroup key={group.label} className="py-1">
                <SidebarGroupLabel
                  className={
                    isProjectBuildGroup
                      ? "text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400"
                      : "text-[11px] uppercase tracking-wider"
                  }
                >
                  {isProjectBuildGroup
                    ? `${projectRoom?.name ?? "Project"} Build`
                    : group.label}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map((item) => (
                      <SidebarMenuItem key={item.slug}>
                        <NavLink
                          to={
                            rId
                              ? `/w/${wsId}/rooms/${rId}/agents/${agentId}/${item.slug}`
                              : `/w/${wsId}/agents/${agentId}/${item.slug}`
                          }
                          onClick={closeMobile}
                        >
                          {({ isActive }) => (
                            <SidebarMenuButton
                              isActive={isActive}
                              className="cursor-pointer"
                              asChild
                            >
                              <span className="flex w-full items-center gap-2">
                                <item.icon />
                                <span className="flex-1 truncate">{item.label}</span>
                                {item.badge && (
                                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    {item.badge}
                                  </span>
                                )}
                              </span>
                            </SidebarMenuButton>
                          )}
                        </NavLink>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
              );
            })}
          </>
        ) : null}
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label} className="py-1">
            <SidebarGroupLabel className="text-[11px] uppercase tracking-wider">{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.links.map((link) => (
                  <SidebarMenuItem key={link.to}>
                    <NavLink to={`/w/${wsId}${link.to}`} end={link.to === ""} onClick={closeMobile}>
                      {({ isActive }) => (
                        <SidebarMenuButton isActive={isActive && !agentId} className="cursor-pointer" asChild>
                          <span>
                            <link.icon />
                            {link.label}
                          </span>
                        </SidebarMenuButton>
                      )}
                    </NavLink>
                    {link.to === "" && (
                      <SidebarMenuAction
                        type="button"
                        aria-label="Create new agent"
                        title="Create new agent"
                        onClick={() => {
                          closeMobile();
                          setCreating(true);
                        }}
                        className="cursor-pointer border border-sidebar-border/80 bg-sidebar-accent/40 text-sidebar-foreground hover:bg-sidebar-accent peer-data-[active=true]/menu-button:border-white/30 peer-data-[active=true]/menu-button:bg-white/15 peer-data-[active=true]/menu-button:text-sidebar-primary-foreground peer-data-[active=true]/menu-button:hover:bg-white/25"
                      >
                        <Plus className="size-3.5" />
                      </SidebarMenuAction>
                    )}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
        <SidebarGroup className="mt-auto">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                className="cursor-pointer"
                onClick={() =>
                  toast("Support & feedback coming soon.")
                }
              >
                <SUPPORT_ITEM.icon />
                {SUPPORT_ITEM.label}
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-2 border-t px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-medium text-foreground">
            {user?.profile.name?.trim() || user?.profile.email}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <NavLink
              to={`/w/${wsId}/account`}
              onClick={closeMobile}
              aria-label="Personal settings"
              title="Personal settings"
              className={({ isActive }) =>
                `inline-flex size-7 cursor-pointer items-center justify-center rounded-md border transition-colors ${
                  isActive
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-border/70 text-muted-foreground hover:bg-accent hover:text-foreground"
                }`
              }
            >
              <Settings className="size-3.5" />
            </NavLink>
            <ThemeToggle />
          </div>
        </div>
        <SignInButton variant="ghost" size="sm" className="justify-start" />
      </SidebarFooter>

      <CreateAgentDialog
        workspaceId={wsId}
        open={creating}
        onOpenChange={setCreating}
      />
    </Sidebar>
  );
}
