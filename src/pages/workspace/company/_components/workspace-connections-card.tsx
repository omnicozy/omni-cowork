import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Link2, Plug, Unplug } from "lucide-react";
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
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type ApiProvider = "growth_crm" | "notion" | "trello" | "github";

const API_PROVIDERS: {
  id: ApiProvider;
  name: string;
  description: string;
  needsBaseUrl?: boolean;
  needsSecondary?: boolean;
  labelPlaceholder: string;
  tokenLabel: string;
  secondaryLabel?: string;
}[] = [
  {
    id: "growth_crm",
    name: "Growth CRM",
    description: "Connect your Growth CRM / WhatsCRM Hub workspace for leads and chats.",
    needsBaseUrl: true,
    labelPlaceholder: "GrowthTeam CRM",
    tokenLabel: "API Key / Bearer Token",
  },
  {
    id: "notion",
    name: "Notion",
    description: "Search Notion pages and databases, read content, and create notes.",
    labelPlaceholder: "Company Notion",
    tokenLabel: "Internal Integration Secret (ntn_... / secret_...)",
  },
  {
    id: "trello",
    name: "Trello",
    description: "List boards and cards, create cards, and move cards across lists.",
    needsSecondary: true,
    labelPlaceholder: "My Trello",
    tokenLabel: "Trello API Key",
    secondaryLabel: "Trello API Token",
  },
  {
    id: "github",
    name: "GitHub",
    description: "Search repositories and issues, and create issues or comments.",
    labelPlaceholder: "GitHub Workspace",
    tokenLabel: "Personal Access Token (ghp_... / github_pat_...)",
  },
];

export default function WorkspaceConnectionsCard({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const connections = useQuery(api.connections.list, { workspaceId });
  const membership = useQuery(api.members.getMyMembership, { workspaceId });
  const saveApiKey = useMutation(api.connections.saveApiKeyConnection);
  const disconnect = useMutation(api.connections.disconnect);
  const createGoogleAuthUrl = useMutation(api.connections.createGoogleAuthUrl);

  const [editing, setEditing] = useState<(typeof API_PROVIDERS)[number] | null>(null);
  const [accountLabel, setAccountLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://app.growthteam.id");
  const [accessToken, setAccessToken] = useState("");
  const [secondarySecret, setSecondarySecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  const isAdmin = membership?.role === "owner" || membership?.role === "admin";
  const byProvider = new Map((connections ?? []).map((c) => [c.provider, c]));
  const googleConn = byProvider.get("google");

  useEffect(() => {
    const connected = searchParams.get("connected");
    const oauthErr = searchParams.get("oauthError");
    if (connected === "google") {
      toast.success("Google account connected!");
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

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      const res = await createGoogleAuthUrl({
        workspaceId,
        redirectAfter: window.location.href.split("?")[0],
      });
      window.location.href = res.url;
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not start Google sign-in."));
      setConnectingGoogle(false);
    }
  };

  const handleDisconnect = async (provider: string, name: string) => {
    try {
      await disconnect({ workspaceId, provider });
      toast.success(`${name} disconnected`);
    } catch (err) {
      toast.error(getErrorMessage(err, `Could not disconnect ${name}`));
    }
  };

  const openModal = (prov: (typeof API_PROVIDERS)[number]) => {
    const existing = byProvider.get(prov.id);
    setEditing(prov);
    setAccountLabel(existing?.accountLabel ?? prov.labelPlaceholder);
    setBaseUrl(existing?.baseUrl ?? "https://app.growthteam.id");
    setAccessToken("");
    setSecondarySecret("");
  };

  const handleSaveApi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await saveApiKey({
        workspaceId,
        provider: editing.id,
        accountLabel: accountLabel.trim() || editing.name,
        baseUrl: editing.needsBaseUrl ? baseUrl.trim() : undefined,
        accessToken: accessToken.trim(),
        secondarySecret: editing.needsSecondary ? secondarySecret.trim() : undefined,
      });
      toast.success(`${editing.name} connected!`);
      setEditing(null);
    } catch (err) {
      toast.error(getErrorMessage(err, `Could not connect ${editing.name}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card p-6">
      <div className="flex items-center gap-2">
        <Plug className="size-4 text-primary" />
        <h2 className="text-base font-semibold">Workspace Connections</h2>
      </div>
      <p className="text-xs text-muted-foreground">
        Connect your company&apos;s external accounts once here. Any agent with that integration enabled can use it safely.
      </p>

      <div className="space-y-2.5">
        {/* 1-Click Google OAuth Connection */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/60 p-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium">Google (Docs, Drive, Sheets, Gmail, Calendar)</p>
              {googleConn && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                  <CheckCircle2 className="size-3" />
                  {googleConn.accountLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Works with both free @gmail.com and paid Google Workspace accounts.
            </p>
          </div>
          {isAdmin && (
            <div className="flex items-center gap-2">
              {googleConn ? (
                <ConfirmDeleteButton
                  size="sm"
                  variant="outline"
                  title="Disconnect Google?"
                  description="Agents using this company Google account will lose access until reconnected."
                  confirmLabel="Disconnect"
                  ariaLabel="Disconnect Google"
                  className="cursor-pointer text-foreground hover:text-destructive"
                  onConfirm={() => handleDisconnect("google", "Google")}
                >
                  <Unplug className="size-3.5" />
                  Disconnect
                </ConfirmDeleteButton>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={connectingGoogle}
                  onClick={() => void handleConnectGoogle()}
                >
                  <Link2 className="size-3.5" />
                  {connectingGoogle ? "Connecting..." : "Connect Google"}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* API-Key Connections */}
        {API_PROVIDERS.map((prov) => {
          const conn = byProvider.get(prov.id);
          return (
            <div
              key={prov.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/60 p-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">{prov.name}</p>
                  {conn && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                      <CheckCircle2 className="size-3" />
                      {conn.accountLabel}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{prov.description}</p>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  {conn && (
                    <ConfirmDeleteButton
                      size="sm"
                      variant="ghost"
                      title={`Disconnect ${prov.name}?`}
                      description={`This removes the saved ${prov.name} API key for this workspace.`}
                      confirmLabel="Disconnect"
                      ariaLabel={`Disconnect ${prov.name}`}
                      className="cursor-pointer text-muted-foreground hover:text-destructive"
                      onConfirm={() => handleDisconnect(prov.id, prov.name)}
                    >
                      Disconnect
                    </ConfirmDeleteButton>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant={conn ? "outline" : "secondary"}
                    onClick={() => openModal(prov)}
                  >
                    {conn ? "Update Key" : "Connect"}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!isAdmin && membership !== undefined && (
        <p className="text-xs text-muted-foreground">
          Only Workspace Owners and Admins can connect or disconnect external accounts.
        </p>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          {editing && (
            <form onSubmit={handleSaveApi} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Connect {editing.name}</DialogTitle>
                <DialogDescription>{editing.description}</DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="conn-label">Connection label</Label>
                <Input
                  id="conn-label"
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder={editing.labelPlaceholder}
                />
              </div>
              {editing.needsBaseUrl && (
                <div className="space-y-1.5">
                  <Label htmlFor="conn-url">CRM URL</Label>
                  <Input
                    id="conn-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://app.growthteam.id"
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="conn-token">{editing.tokenLabel}</Label>
                <Input
                  id="conn-token"
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="Paste key or token..."
                />
              </div>
              {editing.needsSecondary && (
                <div className="space-y-1.5">
                  <Label htmlFor="conn-secondary">{editing.secondaryLabel}</Label>
                  <Input
                    id="conn-secondary"
                    type="password"
                    value={secondarySecret}
                    onChange={(e) => setSecondarySecret(e.target.value)}
                    placeholder="Paste token..."
                  />
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || !accessToken.trim()}>
                  {saving ? "Saving..." : "Save connection"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
