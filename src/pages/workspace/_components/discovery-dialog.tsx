import { useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Compass,
  GraduationCap,
  Eye,
  FileText,
  Globe,
  Pencil,
  RotateCcw,
  Sparkles,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { DISCOVERY_LIMITS, type DiscoveryMode } from "@/convex/lib/discovery_prompt.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import MarkdownView from "@/components/markdown-view.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type DiscoveryDialogProps = {
  workspaceId: Id<"workspaces">;
  mode: DiscoveryMode;
  roomId?: Id<"rooms">;
  subjectName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (result: { savedDocId?: string; savedCanvasItemId?: Id<"projectCanvasItems"> }) => void;
};

export default function DiscoveryDialog({
  workspaceId,
  mode,
  roomId,
  subjectName,
  open,
  onOpenChange,
  onSaved,
}: DiscoveryDialogProps) {
  const session = useQuery(
    api.discovery.getLatestSession,
    open ? { workspaceId, mode, roomId } : "skip",
  );
  const agents = useQuery(api.agents.list, open ? { workspaceId } : "skip");
  const cosName = agents?.find((a) => a.systemRole === "chief_of_staff")?.name ?? "Chief of Staff";

  const startSession = useAction(api.discovery.startSession);
  const sendReply = useMutation(api.discovery.sendReply);
  const synthesizeDraft = useMutation(api.discovery.synthesizeDraft);
  const saveOutput = useMutation(api.discovery.saveOutput);
  const resetSession = useMutation(api.discovery.resetSession);

  const [seedName, setSeedName] = useState(subjectName ?? "");
  const [seedUrl, setSeedUrl] = useState("");
  const [seedNotes, setSeedNotes] = useState("");
  const [replyText, setReplyText] = useState("");
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [forceInterview, setForceInterview] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editedTitle, setEditedTitle] = useState<string | null>(null);
  const [editedMarkdown, setEditedMarkdown] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isCompany = mode === "company";
  const heading = isCompany ? "Guided Company Discovery" : "Guided Client Discovery & KYC";
  const subtitle = isCompany
    ? `${cosName} runs a focused diagnostic interview to clarify your business, customers, and priorities—then saves a Company Profile for all agents.`
    : `${cosName} facilitates a structured KYC diagnostic with you (and your client) to uncover root needs and generate a Client Brief directly in the canvas.`;

  const isStreaming = session?.status === "streaming";
  const isSynthesizing = session?.status === "synthesizing";
  const hasDraft =
    Boolean(session?.draftMarkdown) &&
    (session?.status === "ready" || session?.status === "saved") &&
    !forceInterview;

  const effectiveTitle =
    editedTitle ??
    session?.draftTitle ??
    (isCompany
      ? `Company Discovery Profile — ${subjectName ?? "Our Company"}`
      : `Client Brief — ${subjectName ?? "Client"}`);
  const effectiveMarkdown = editedMarkdown ?? session?.draftMarkdown ?? "";

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = (await file.text()).trim().slice(0, DISCOVERY_LIMITS.seedNotes);
      if (!text) {
        toast.error("That file appears empty.");
        return;
      }
      setSeedNotes((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${text}`.slice(0, DISCOVERY_LIMITS.seedNotes) : text,
      );
      toast.success(`Loaded notes from ${file.name}`);
    } catch {
      toast.error("Could not read that file. Try .txt or .md notes.");
    } finally {
      e.target.value = "";
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (starting) return;
    setStarting(true);
    setForceInterview(false);
    setEditedTitle(null);
    setEditedMarkdown(null);
    try {
      await startSession({
        workspaceId,
        mode,
        roomId,
        subjectName: seedName.trim() || subjectName || undefined,
        seedUrl: seedUrl.trim() || undefined,
        seedNotes: seedNotes.trim() || undefined,
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not start discovery interview"));
    } finally {
      setStarting(false);
    }
  };

  const handleSendReply = async () => {
    if (!session || !replyText.trim() || sending || isStreaming || isSynthesizing) return;
    setSending(true);
    try {
      await sendReply({ sessionId: session._id, content: replyText });
      setReplyText("");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send reply"));
    } finally {
      setSending(false);
    }
  };

  const handleGenerateDraft = async () => {
    if (!session || isStreaming || isSynthesizing) return;
    setForceInterview(false);
    setEditedTitle(null);
    setEditedMarkdown(null);
    try {
      await synthesizeDraft({ sessionId: session._id });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not generate discovery brief"));
    }
  };

  const handleSave = async () => {
    if (!session || !effectiveTitle.trim() || !effectiveMarkdown.trim() || saving) return;
    setSaving(true);
    try {
      const result = await saveOutput({
        sessionId: session._id,
        title: effectiveTitle,
        markdown: effectiveMarkdown,
      });
      toast.success(
        isCompany
          ? "Company Discovery Profile saved to Company Knowledge!"
          : "Client Brief saved to Project Docs & Canvas!",
      );
      onSaved?.(result);
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save discovery output"));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!session) return;
    try {
      await resetSession({ sessionId: session._id });
      setForceInterview(false);
      setEditedTitle(null);
      setEditedMarkdown(null);
      setEditMode(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not reset session"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[84vh] max-h-[760px] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4">
          <div className="flex items-center gap-2.5 pr-8">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Compass className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex items-center gap-2 text-base">
                <span>{heading}</span>
                <Badge variant="secondary" className="text-[10px] font-normal">
                  Facilitated by {cosName}
                </Badge>
              </DialogTitle>
              <DialogDescription className="pt-0.5 text-xs">{subtitle}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {session === undefined ? (
          <div className="flex flex-1 items-center justify-center">
            <Spinner />
          </div>
        ) : !session ? (
          <form onSubmit={(e) => void handleStart(e)} className="flex-1 space-y-4 overflow-y-auto p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="discovery-subject">
                  {isCompany ? "Company name" : "Client / project name"}
                </Label>
                <Input
                  id="discovery-subject"
                  value={seedName}
                  onChange={(e) => setSeedName(e.target.value)}
                  maxLength={DISCOVERY_LIMITS.subjectName}
                  placeholder={isCompany ? "e.g. Acme Advisory" : "e.g. Northstar Corp"}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="discovery-url" className="flex items-center gap-1.5">
                  <Globe className="size-3.5 text-muted-foreground" />
                  Website URL (optional)
                </Label>
                <Input
                  id="discovery-url"
                  value={seedUrl}
                  onChange={(e) => setSeedUrl(e.target.value)}
                  maxLength={DISCOVERY_LIMITS.seedUrl}
                  placeholder="https://example.com"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="discovery-notes">
                  {isCompany
                    ? "Company profile, deck notes, or quick basics (optional)"
                    : "Client background, RFP notes, or initial context (optional)"}
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 cursor-pointer gap-1.5 px-2.5 text-xs"
                >
                  <Upload className="size-3" /> Upload .txt / .md
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  className="hidden"
                  onChange={(e) => void handleFilePick(e)}
                />
              </div>
              <Textarea
                id="discovery-notes"
                rows={7}
                value={seedNotes}
                onChange={(e) => setSeedNotes(e.target.value)}
                maxLength={DISCOVERY_LIMITS.seedNotes}
                placeholder={
                  isCompany
                    ? "Paste any overview, services, target audience notes—or leave blank and let your Chief of Staff interview you step by step."
                    : "Paste what you know about the client so far—or leave blank and run a fresh diagnostic interview together."
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border bg-card/60 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span>
                {cosName} will review what you share, ask sharp follow-ups one step at a time, and turn your answers into a structured{" "}
                {isCompany ? "Company Profile" : "Client Brief"}.
              </span>
              <Button type="submit" disabled={starting} className="shrink-0 cursor-pointer gap-1.5">
                {starting && <Spinner />}
                <Sparkles className="size-3.5" />
                Start Discovery Interview
              </Button>
            </div>
          </form>
        ) : hasDraft ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/50 px-5 py-2.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-medium">
                  {session.status === "saved" ? "Saved discovery brief" : "Ready to review & save"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setForceInterview(true)}
                  className="h-7 cursor-pointer gap-1 px-2 text-xs"
                >
                  <ArrowLeft className="size-3.5" /> Back to interview
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditMode((v) => !v)}
                  className="h-7 cursor-pointer gap-1 px-2 text-xs"
                >
                  {editMode ? <Eye className="size-3.5" /> : <Pencil className="size-3.5" />}
                  {editMode ? "Preview" : "Edit"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleReset()}
                  className="h-7 cursor-pointer gap-1 px-2 text-xs text-muted-foreground"
                >
                  <RotateCcw className="size-3.5" /> Start over
                </Button>
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              <div className="space-y-1">
                <Label htmlFor="discovery-draft-title" className="text-xs">
                  Document title
                </Label>
                <Input
                  id="discovery-draft-title"
                  value={effectiveTitle}
                  onChange={(e) => setEditedTitle(e.target.value)}
                  maxLength={120}
                />
              </div>
              {editMode ? (
                <Textarea
                  value={effectiveMarkdown}
                  onChange={(e) => setEditedMarkdown(e.target.value)}
                  rows={16}
                  className="font-mono text-xs leading-relaxed"
                />
              ) : (
                <div className="rounded-lg border bg-card p-4">
                  <MarkdownView markdown={effectiveMarkdown} />
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t bg-background px-5 py-3">
              <Button variant="ghost" onClick={() => onOpenChange(false)} className="cursor-pointer">
                Close
              </Button>
              <Button
                onClick={() => void handleSave()}
                disabled={saving || !effectiveTitle.trim() || !effectiveMarkdown.trim()}
                className="cursor-pointer gap-1.5"
              >
                {saving && <Spinner />}
                <FileText className="size-3.5" />
                {isCompany ? "Save to Company Knowledge" : "Save Client Brief to Project & Canvas"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/50 px-5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant="outline" className="max-w-[200px] truncate text-[11px]">
                  {session.subjectName}
                </Badge>
                {session.seedUrl && (
                  <Badge variant="secondary" className="max-w-[220px] truncate text-[11px]">
                    <Globe className="mr-1 size-3" />
                    {session.seedUrl}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={isStreaming || isSynthesizing}
                  onClick={() => void handleGenerateDraft()}
                  className="h-7 cursor-pointer gap-1.5 px-2.5 text-xs"
                >
                  {isSynthesizing && <Spinner />}
                  <FileText className="size-3.5" />
                  {isCompany ? "Generate Profile" : "Generate Client Brief"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleReset()}
                  className="h-7 cursor-pointer gap-1 px-2 text-xs text-muted-foreground"
                >
                  <RotateCcw className="size-3.5" /> Start over
                </Button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {session.messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex justify-end">
                    <p className="max-w-[82%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">
                      {m.content}
                    </p>
                  </div>
                ) : (
                  <div key={m.id} className="flex gap-2.5">
                    <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <GraduationCap className="size-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-medium">{cosName}</p>
                      {m.content ? (
                        <MarkdownContent text={m.content} streaming={isStreaming} />
                      ) : (
                        <p className="text-xs text-muted-foreground">Analyzing & preparing next diagnostic question...</p>
                      )}
                    </div>
                  </div>
                ),
              )}
              {isSynthesizing && (
                <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground">
                  <Spinner /> Synthesizing validated insights into a structured draft...
                </div>
              )}
              {session.status === "error" && session.error && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                  {session.error}
                </div>
              )}
            </div>

            <div className="shrink-0 border-t bg-background p-3">
              <div className="flex items-end gap-2">
                <Textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendReply();
                    }
                  }}
                  disabled={isStreaming || isSynthesizing}
                  placeholder={
                    isCompany
                      ? "Answer the diagnostic question (Enter to send)..."
                      : "Share the client's answer or nuance (Enter to send)..."
                  }
                  className="min-h-[52px] resize-none text-sm"
                />
                <Button
                  type="button"
                  size="icon"
                  disabled={!replyText.trim() || sending || isStreaming || isSynthesizing}
                  onClick={() => void handleSendReply()}
                  aria-label="Send reply"
                  className="size-10 shrink-0 cursor-pointer"
                >
                  {sending ? <Spinner /> : <ArrowUp className="size-4" />}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
