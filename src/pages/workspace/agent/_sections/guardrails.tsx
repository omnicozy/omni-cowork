import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { ChevronDown, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { GUARDRAIL_LIMITS } from "@/convex/lib/agent_config.ts";
import type { AgentGuardrail } from "@/convex/schema/agents.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { GUARDRAIL_TEMPLATES, type GuardrailTemplate } from "../_lib/guardrail-catalog.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import SectionCard from "../_components/section-card.tsx";
import GuardrailDialog from "../_components/guardrails/guardrail-dialog.tsx";

export default function GuardrailsSection() {
  const { agent, draft, setField } = useAgentDraft();
  const isProjectAgent = agent.scope === "project";
  const companyRules = useQuery(
    api.rules.list,
    isProjectAgent ? "skip" : { workspaceId: agent.workspaceId },
  );
  const items = draft.guardrails ?? [];
  const [dialogOpen, setDialogOpen] = useState(false);
  const [template, setTemplate] = useState<GuardrailTemplate | null>(null);

  const activeCompanyRules = (companyRules ?? []).filter((r) => r.enabled);

  const openDialog = (t: GuardrailTemplate | null) => {
    if (items.length >= GUARDRAIL_LIMITS.maxGuardrails) {
      toast.error(`You can add up to ${GUARDRAIL_LIMITS.maxGuardrails} guardrails`);
      return;
    }
    setTemplate(t);
    setDialogOpen(true);
  };

  const updateGuardrails = (next: AgentGuardrail[]) => setField("guardrails", next);

  const save = (g: { name: string; rule: string }) => {
    updateGuardrails([...items, { ...g, id: crypto.randomUUID(), enabled: true }]);
    setDialogOpen(false);
  };

  const createMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="cursor-pointer">
          <Plus className="size-4" /> Add guardrail <ChevronDown className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onSelect={() => openDialog(null)} className="cursor-pointer">
          Custom guardrail
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {GUARDRAIL_TEMPLATES.map((t) => (
          <DropdownMenuItem key={t.slug} onSelect={() => openDialog(t)} className="cursor-pointer">
            <t.icon className="size-4" /> {t.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4">
      {!isProjectAgent && (
      <SectionCard
        title="Company Guardrails"
        hint="Enabled company rules apply automatically across all agents."
        action={
          <Link
            to={`/w/${agent.workspaceId}/sops?tab=rules`}
            className="text-xs font-medium text-primary hover:underline"
          >
            Manage Playbooks &amp; Rules
          </Link>
        }
      >
        {companyRules === undefined ? (
          <Skeleton className="h-16 w-full" />
        ) : activeCompanyRules.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No active company rules yet. Add company-wide rules in Playbooks &amp; Rules.
          </p>
        ) : (
          <ul className="space-y-2">
            {activeCompanyRules.map((r) => (
              <li key={r._id} className="rounded-lg border bg-background p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{r.title}</p>
                  <Badge variant="secondary">Inherited</Badge>
                </div>
                <p className="pt-1 text-xs text-muted-foreground">{r.text}</p>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      )}

      <SectionCard
        title="Role-Specific Guardrails"
        hint="Extra rules enforced only on this agent."
        action={items.length > 0 ? createMenu : undefined}
      >
        {items.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ShieldCheck />
              </EmptyMedia>
              <EmptyTitle>No role-specific guardrails</EmptyTitle>
              <EmptyDescription>Add extra boundaries specific to this agent&apos;s job.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => openDialog(null)} className="cursor-pointer">
                <Plus className="size-4" /> Add guardrail
              </Button>
              <p className="pt-4 text-sm text-muted-foreground">or from a template</p>
              <ul className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {GUARDRAIL_TEMPLATES.map((t) => (
                  <li key={t.slug}>
                    <button
                      type="button"
                      onClick={() => openDialog(t)}
                      className="flex h-full w-full cursor-pointer items-start gap-2 rounded-xl border bg-card p-3 text-left hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <t.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{t.name}</span>
                        <span className="block text-xs text-muted-foreground">{t.description}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </EmptyContent>
          </Empty>
        ) : (
          <ul className="space-y-2">
            {items.map((g) => (
              <li key={g.id} className="flex items-center gap-3 rounded-lg border bg-background p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{g.name}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{g.rule}</p>
                </div>
                <Switch
                  checked={g.enabled}
                  aria-label={`Enable ${g.name}`}
                  onCheckedChange={(on) =>
                    updateGuardrails(items.map((x) => (x.id === g.id ? { ...x, enabled: on } : x)))
                  }
                />
                <ConfirmDeleteButton
                  itemName={g.name}
                  itemType="guardrail"
                  onConfirm={() => updateGuardrails(items.filter((x) => x.id !== g.id))}
                />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <p className="pb-2 text-center text-xs text-muted-foreground">
        Try it in Test chat on the right. Changes apply before you save.
      </p>
      <GuardrailDialog open={dialogOpen} template={template} onSave={save} onClose={() => setDialogOpen(false)} />
    </div>
  );
}
