import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Cable, CheckCircle2, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { findIntegration } from "@/convex/lib/integrations.ts";
import { requiredProviderForSlug } from "@/convex/lib/integration_tools.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import IntegrationCatalog from "../_components/integrations/integration-catalog.tsx";

export default function IntegrationsSection() {
  const { workspaceId, agentId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const wsId = workspaceId as Id<"workspaces"> | undefined;
  const agId = agentId as Id<"agents"> | undefined;
  const { agent, draft, setField } = useAgentDraft();
  const isProjectAgent = agent.scope === "project";
  const added = draft.integrations ?? [];
  const [open, setOpen] = useState(false);

  const connections = useQuery(
    api.connections.list,
    wsId ? { workspaceId: wsId, agentId: agId } : "skip",
  );
  const saveApiKey = useMutation(api.connections.saveApiKeyConnection);
  const disconnect = useMutation(api.connections.disconnect);
  const createGoogleAuthUrl = useMutation(api.connections.createGoogleAuthUrl);

  const [overrideTarget, setOverrideTarget] = useState<{
    provider: string;
    name: string;
  } | null>(null);
  const [accountLabel, setAccountLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://app.growthteam.id");
  const [accessToken, setAccessToken] = useState("");
  const [secondarySecret, setSecondarySecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  useEffect(() => {
    const connected = searchParams.get("connected");
    const oauthErr = searchParams.get("oauthError");
    if (connected === "google") {
      toast.success("Custom Google account connected for this agent!");
      const next = new URLSearchParams(searchParams);
      next.delete("connected");
      setSearchParams(next, { replace: true });
    } else if (oauthErr) {
      toast.error(`Google connection failed (${oauthErr}).`);
      const next = new URLSearchParams(searchParams);
      next.delete("oauthError");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const workspaceByProvider = new Map(
    isProjectAgent
      ? []
      : (connections ?? []).filter((c) => !c.agentId).map((c) => [c.provider, c]),
  );
  const agentByProvider = new Map(
    (connections ?? []).filter((c) => agId && c.agentId === agId).map((c) => [c.provider, c]),
  );

  const handleOverride = async (provider: string, name: string) => {
    if (!wsId || !agId) return;
    if (provider === "google") {
      setConnectingGoogle(true);
      try {
        const res = await createGoogleAuthUrl({
          workspaceId: wsId,
          agentId: agId,
          redirectAfter: window.location.href.split("?")[0],
        });
        window.location.assign(res.url);
      } catch (err) {
        toast.error(getErrorMessage(err, "Could not start Google sign-in."));
        setConnectingGoogle(false);
      }
      return;
    }
    const existing = agentByProvider.get(provider);
    setOverrideTarget({ provider, name });
    setAccountLabel(existing?.accountLabel ?? `Custom ${name}`);
    setBaseUrl(existing?.baseUrl ?? "https://app.growthteam.id");
    setAccessToken("");
    setSecondarySecret("");
  };

  const handleResetToCompany = async (provider: string, name: string) => {
    if (!wsId || !agId) return;
    try {
      await disconnect({ workspaceId: wsId, agentId: agId, provider });
      toast.success(`${name} reset to Company connection`);
    } catch (err) {
      toast.error(getErrorMessage(err, `Could not reset ${name}`));
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsId || !agId || !overrideTarget) return;
    setSaving(true);
    try {
      await saveApiKey({
        workspaceId: wsId,
        agentId: agId,
        provider: overrideTarget.provider,
        accountLabel: accountLabel.trim() || `Custom ${overrideTarget.name}`,
        baseUrl: overrideTarget.provider === "growth_crm" ? baseUrl.trim() : undefined,
        accessToken: accessToken.trim(),
        secondarySecret: overrideTarget.provider === "trello" ? secondarySecret.trim() : undefined,
      });
      toast.success(`Custom ${overrideTarget.name} connected for this agent!`);
      setOverrideTarget(null);
    } catch (err) {
      toast.error(getErrorMessage(err, `Could not save custom ${overrideTarget.name}`));
    } finally {
      setSaving(false);
    }
  };

  const addButton = (
    <Button size="sm" onClick={() => setOpen(true)} className="cursor-pointer">
      <Plus className="size-4" /> Add integration
    </Button>
  );

  return (
    <div className="space-y-4">
      {added.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Cable />
            </EmptyMedia>
            <EmptyTitle>No integrations yet</EmptyTitle>
            <EmptyDescription>Give this agent outside tools, like searching the web.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addButton}</EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex justify-end">{addButton}</div>
          <ul className="space-y-2">
            {added.map((slug) => {
              const def = findIntegration(slug);
              const provider = requiredProviderForSlug(slug);
              const customConn = provider ? agentByProvider.get(provider) : undefined;
              const companyConn = provider ? workspaceByProvider.get(provider) : undefined;
              return (
                <li key={slug} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium">{def?.name ?? slug}</p>
                      {provider && connections !== undefined && (
                        customConn ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-400">
                            <CheckCircle2 className="size-2.5" />
                            Custom: {customConn.accountLabel}
                          </span>
                        ) : companyConn ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                            <CheckCircle2 className="size-2.5" />
                            Company: {companyConn.accountLabel}
                          </span>
                        ) : isProjectAgent ? (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Not connected (Sandbox)
                          </span>
                        ) : wsId ? (
                          <Link
                            to={`/w/${wsId}/settings`}
                            className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400 hover:underline"
                          >
                            Connect in Settings →
                          </Link>
                        ) : null
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{def?.description}</p>
                  </div>
                  {provider && agId && (
                    customConn ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 shrink-0 px-2 text-xs"
                        onClick={() => void handleResetToCompany(provider, def?.name ?? slug)}
                      >
                        <RotateCcw className="size-3" />
                        {isProjectAgent ? "Disconnect" : "Reset to Company"}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={connectingGoogle && provider === "google"}
                        className="h-7 shrink-0 px-2 text-xs"
                        onClick={() => void handleOverride(provider, def?.name ?? slug)}
                      >
                        <SlidersHorizontal className="size-3" />
                        {connectingGoogle && provider === "google"
                          ? "Connecting..."
                          : isProjectAgent
                            ? "Connect"
                            : "Override"}
                      </Button>
                    )
                  )}
                  <ConfirmDeleteButton
                    itemName={def?.name ?? slug}
                    itemType="integration"
                    ariaLabel={`Remove ${def?.name ?? slug}`}
                    onConfirm={() => setField("integrations", added.filter((s) => s !== slug))}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="pb-2 text-center text-xs text-muted-foreground">
        Try it in Test chat on the right. Changes apply before you save.
      </p>
      <IntegrationCatalog
        open={open}
        added={added}
        onAdd={(slug) => {
          setField("integrations", [...added, slug]);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />

      <Dialog open={Boolean(overrideTarget)} onOpenChange={(v) => !v && setOverrideTarget(null)}>
        <DialogContent className="sm:max-w-md">
          {overrideTarget && (
            <form onSubmit={handleSaveOverride} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Override {overrideTarget.name} for this Agent</DialogTitle>
                <DialogDescription>
                  Connect a dedicated account that only this agent will use instead of the Company default.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="ov-label">Account label</Label>
                <Input
                  id="ov-label"
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder={`Personal ${overrideTarget.name}`}
                />
              </div>
              {overrideTarget.provider === "growth_crm" && (
                <div className="space-y-1.5">
                  <Label htmlFor="ov-url">CRM URL</Label>
                  <Input
                    id="ov-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://app.growthteam.id"
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="ov-token">
                  {overrideTarget.provider === "trello" ? "Trello API Key" : "API Key / Token"}
                </Label>
                <Input
                  id="ov-token"
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="Paste key or token..."
                />
              </div>
              {overrideTarget.provider === "trello" && (
                <div className="space-y-1.5">
                  <Label htmlFor="ov-secondary">Trello API Token</Label>
                  <Input
                    id="ov-secondary"
                    type="password"
                    value={secondarySecret}
                    onChange={(e) => setSecondarySecret(e.target.value)}
                    placeholder="Paste token..."
                  />
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setOverrideTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || !accessToken.trim()}>
                  {saving ? "Saving..." : "Save override"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
