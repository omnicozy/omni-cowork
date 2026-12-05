import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { Link, NavLink, useParams } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import {
  Bot,
  Brain,
  Briefcase,
  ChevronDown,
  Coffee,
  CreditCard,
  FileText,
  FolderKanban,
  Megaphone,
  Plus,
  Presentation,
  Receipt,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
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

type NavGroup = {
  label: string;
  links: Array<{
    to: string;
    label: string;
    icon: LucideIcon;
    badge?: string;
  }>;
};

const NAV_GROUPS: NavGroup[] = [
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
    label: "The Workspace",
    links: [
      { to: "/marketing", label: "Marketing", icon: Megaphone },
      { to: "/sales-ops", label: "Sales & Operations", icon: Briefcase },
      { to: "/back-office", label: "Back Office", icon: Receipt, badge: "Soon" },
    ],
  },
  {
    label: "Company Brain",
    links: [
      { to: "/knowledge", label: "Knowledge Base", icon: Brain },
      { to: "/sops", label: "Playbooks & Rules", icon: FileText },
      { to: "/governance", label: "Activity & Audits", icon: ShieldCheck },
    ],
  },
  {
    label: "Settings",
    links: [
      { to: "/members", label: "Team & Permissions", icon: UserPlus },
      { to: "/settings", label: "Connections & Defaults", icon: SlidersHorizontal },
      { to: "/billing", label: "Billing & Plan", icon: CreditCard },
    ],
  },
];

const COLLAPSED_STORAGE_KEY = "omni-cowork:sidebar-collapsed-groups";

function loadCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function CollapsibleSidebarSection({
  label,
  labelClassName,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  labelClassName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="group/collapsible">
      <SidebarGroup className="py-1">
        <SidebarGroupLabel
          asChild
          className={`cursor-pointer justify-between text-[11px] uppercase tracking-wider transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground ${labelClassName ?? ""}`}
        >
          <CollapsibleTrigger
            type="button"
            aria-label={`Toggle ${label} section`}
          >
            <span className="truncate">{label}</span>
            <ChevronDown className="!size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=closed]/collapsible:-rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>{children}</SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

export default function WorkspaceSidebar() {
  const { workspaceId, agentId, roomId } = useParams();
  const { user } = useAuth();
  const { setOpenMobile } = useSidebar();
  const [creating, setCreating] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(
    loadCollapsedGroups,
  );
  const wsId = workspaceId as Id<"workspaces">;
  const rId = roomId as Id<"rooms"> | undefined;
  const projectRoom = useQuery(api.rooms.get, rId && agentId ? { roomId: rId } : "skip");
  const closeMobile = () => setOpenMobile(false);

  const setGroupOpen = (groupKey: string, open: boolean) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupKey]: !open };
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write failures (e.g. private browsing quota).
      }
      return next;
    });
  };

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
              const sectionLabel = isProjectBuildGroup
                ? `${projectRoom?.name ?? "Project"} Build`
                : group.label;
              const groupKey = `agent:${group.label}`;
              return (
                <CollapsibleSidebarSection
                  key={group.label}
                  label={sectionLabel}
                  labelClassName={
                    isProjectBuildGroup
                      ? "font-semibold text-amber-600 dark:text-amber-400"
                      : undefined
                  }
                  open={!collapsedGroups[groupKey]}
                  onOpenChange={(open) => setGroupOpen(groupKey, open)}
                >
                  <SidebarMenu>
                    {group.items.map((item) => (
                      <SidebarMenuItem key={item.slug}>
                        <NavLink
                          to={
                            rId
                              ? `/w/${wsId}/rooms/${rId}/agents/${agentId}/${item.slug}`
                              : `/w/${wsId}/agents/${agentId}/${item.slug}`
                          }
                          className="block w-full"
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
                </CollapsibleSidebarSection>
              );
            })}
          </>
        ) : (
          NAV_GROUPS.map((group) => {
            const groupKey = `nav:${group.label}`;
            return (
              <CollapsibleSidebarSection
                key={group.label}
                label={group.label}
                open={!collapsedGroups[groupKey]}
                onOpenChange={(open) => setGroupOpen(groupKey, open)}
              >
                <SidebarMenu>
                  {group.links.map((link) => (
                    <SidebarMenuItem key={link.to}>
                      <NavLink
                        to={`/w/${wsId}${link.to}`}
                        end={link.to === ""}
                        className="block w-full"
                        onClick={closeMobile}
                      >
                        {({ isActive }) => (
                          <SidebarMenuButton isActive={isActive} className="cursor-pointer" asChild>
                            <span className="flex w-full items-center gap-2">
                              <link.icon />
                              <span className="flex-1 truncate">{link.label}</span>
                              {link.badge && (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {link.badge}
                                </span>
                              )}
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
              </CollapsibleSidebarSection>
            );
          })
        )}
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
