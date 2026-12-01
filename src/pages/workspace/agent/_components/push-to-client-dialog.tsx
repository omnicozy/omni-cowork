import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, Copy, Download, Link2, Rocket, Send } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Input } from "@/components/ui/input.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function PushToClientDialog({
  open,
  onOpenChange,
  agentId,
  agentName,
  sourceWorkspaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: Id<"agents">;
  agentName: string;
  sourceWorkspaceId: Id<"workspaces">;
}) {
  const targetWorkspaces = useQuery(
    api.handoffs.listTargetWorkspaces,
    open ? { excludeWorkspaceId: sourceWorkspaceId } : "skip",
  );
  const pushToWorkspace = useMutation(api.handoffs.pushToWorkspace);
  const createHandoffLink = useMutation(api.handoffs.createHandoffLink);

  const [selectedWs, setSelectedWs] = useState<string>("");
  const [pushing, setPushing] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [handoffUrl, setHandoffUrl] = useState<string>("");
  const [bundleJson, setBundleJson] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const handleDirectPush = async () => {
    if (!selectedWs) return;
    setPushing(true);
    try {
      const res = await pushToWorkspace({
        sourceAgentId: agentId,
        targetWorkspaceId: selectedWs as Id<"workspaces">,
      });
      toast.success(
        res.updated
          ? `Updated "${agentName}" in client workspace`
          : `Pushed "${agentName}" to client workspace`,
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not push agent to workspace"));
    } finally {
      setPushing(false);
    }
  };

  const handleGeneratePackage = async () => {
    setCreatingLink(true);
    try {
      const res = await createHandoffLink({ sourceAgentId: agentId });
      const url = `${window.location.origin}/handoff/${res.token}`;
      setHandoffUrl(url);
      setBundleJson(res.bundleJson);
      toast.success("Client handoff package ready");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not generate handoff package"));
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopy = async () => {
    if (!handoffUrl) return;
    await navigator.clipboard.writeText(handoffUrl);
    setCopied(true);
    toast.success("Handoff link copied");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = async () => {
    let json = bundleJson;
    if (!json) {
      setCreatingLink(true);
      try {
        const res = await createHandoffLink({ sourceAgentId: agentId });
        json = res.bundleJson;
        setHandoffUrl(`${window.location.origin}/handoff/${res.token}`);
        setBundleJson(json);
      } catch (error) {
        toast.error(getErrorMessage(error, "Could not export agent bundle"));
        setCreatingLink(false);
        return;
      } finally {
        setCreatingLink(false);
      }
    }
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${agentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-bundle.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Agent bundle downloaded");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Rocket className="size-4 text-primary" />
            Push &ldquo;{agentName}&rdquo; to Client
          </DialogTitle>
          <DialogDescription>
            Packages instructions, personality, skills, guardrails, agent docs, and eval checks.
            Internal room chats and agency notes stay behind.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="direct" className="pt-2">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="direct">Direct Push</TabsTrigger>
            <TabsTrigger value="link">Handoff Link</TabsTrigger>
            <TabsTrigger value="bundle">Bundle File</TabsTrigger>
          </TabsList>

          <TabsContent value="direct" className="space-y-4 pt-3">
            <div className="space-y-2">
              <Label>Target client workspace</Label>
              {targetWorkspaces === undefined ? (
                <p className="text-xs text-muted-foreground">Loading workspaces…</p>
              ) : targetWorkspaces.length === 0 ? (
                <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                  You don&apos;t have editor access to any other workspace yet. Use the{" "}
                  <strong>Handoff Link</strong> or <strong>Bundle File</strong> tab to send this
                  agent to a client.
                </p>
              ) : (
                <Select value={selectedWs} onValueChange={setSelectedWs}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a workspace…" />
                  </SelectTrigger>
                  <SelectContent>
                    {targetWorkspaces.map((ws) => (
                      <SelectItem key={ws._id} value={ws._id}>
                        {ws.name} ({ws.role})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="flex justify-end">
              <Button
                disabled={!selectedWs || pushing}
                onClick={() => void handleDirectPush()}
                className="gap-1.5"
              >
                <Send className="size-3.5" />
                {pushing ? "Pushing…" : "Push to Workspace"}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="link" className="space-y-4 pt-3">
            <p className="text-xs text-muted-foreground">
              Generate a one-time handoff link. Your client opens it, signs into their GrowthAgents
              account, and installs this agent into their workspace.
            </p>
            {handoffUrl ? (
              <div className="flex items-center gap-2">
                <Input readOnly value={handoffUrl} className="font-mono text-xs" />
                <Button size="sm" variant="secondary" onClick={() => void handleCopy()}>
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            ) : (
              <Button
                disabled={creatingLink}
                onClick={() => void handleGeneratePackage()}
                className="gap-1.5"
              >
                <Link2 className="size-3.5" />
                {creatingLink ? "Generating…" : "Generate One-Time Handoff Link"}
              </Button>
            )}
          </TabsContent>

          <TabsContent value="bundle" className="space-y-4 pt-3">
            <p className="text-xs text-muted-foreground">
              Download a portable <code>.json</code> agent bundle that any client can import from
              their GrowthAgents workspace.
            </p>
            <Button
              disabled={creatingLink}
              onClick={() => void handleDownload()}
              className="gap-1.5"
            >
              <Download className="size-3.5" />
              {creatingLink ? "Preparing…" : "Download Agent Bundle (.json)"}
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
