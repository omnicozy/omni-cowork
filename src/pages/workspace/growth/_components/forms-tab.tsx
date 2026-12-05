import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Calculator,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  Redo2,
  Route,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  calculateFormQuote,
  formatQuoteEstimateText,
  type CrmFormPatchPayload,
} from "@/convex/lib/crm_form_calc.ts";
import { ConfirmDeleteDialog } from "@/components/confirm-delete.tsx";
import LeadFormRenderer from "@/components/crm/lead-form-renderer.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";
import FormManualDialog from "./form-manual-dialog.tsx";
import {
  applyPatchToDraft,
  buildStudioContextSummary,
  createStarterDraft,
  docToDraft,
  type AfterSubmitAction,
  type LeadFormDraftState,
} from "./form-studio-types.ts";

function sanitizePhoneOptional(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, "");
  return digits.length > 0 ? digits : undefined;
}

export default function FormsTab({
  workspaceId,
  onStudioContextChange,
}: {
  workspaceId: Id<"workspaces">;
  onStudioContextChange?: (summary: string | undefined) => void;
}) {
  const forms = useQuery(api.crm_intake.listLeadForms, { workspaceId });
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const upsertLeadForm = useMutation(api.crm_intake.upsertLeadForm);
  const deleteLeadForm = useMutation(api.crm_intake.deleteLeadForm);
  const bridge = useOptionalWorkspaceEditorBridge();

  const [selectedFormId, setSelectedFormId] = useState<string | null>(null);
  const [draft, setDraft] = useState<LeadFormDraftState | null>(null);
  const [undoStack, setUndoStack] = useState<LeadFormDraftState[]>([]);
  const [redoStack, setRedoStack] = useState<LeadFormDraftState[]>([]);
  const [dirty, setDirty] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [previewValues, setPreviewValues] = useState<Record<string, string>>({});
  const [previewSubmitNote, setPreviewSubmitNote] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const activeSavedForm = useMemo(
    () =>
      selectedFormId && forms
        ? forms.find((f) => f._id === selectedFormId) ?? null
        : (forms?.[0] ?? null),
    [forms, selectedFormId],
  );

  // Hydrate initial draft automatically when saved forms load cleanly (without clobbering unsaved work)
  useEffect(() => {
    if (draft !== null || dirty) return;
    if (forms === undefined || pipelines === undefined) return;
    if (activeSavedForm) {
      setSelectedFormId(activeSavedForm._id);
      setDraft(docToDraft(activeSavedForm, pipelines));
      setUndoStack([]);
      setRedoStack([]);
      setPreviewValues({});
      setPreviewSubmitNote(null);
    }
  }, [forms, pipelines, activeSavedForm, draft, dirty]);

  // Keep saved form view synced if saved remotely while clean
  useEffect(() => {
    if (dirty || !activeSavedForm || !pipelines || !draft) return;
    if (draft.formId !== activeSavedForm._id) {
      setDraft(docToDraft(activeSavedForm, pipelines));
      setUndoStack([]);
      setRedoStack([]);
      setPreviewValues({});
      setPreviewSubmitNote(null);
    }
  }, [activeSavedForm, pipelines, draft, dirty]);

  const draftRef = useRef(draft);
  const pipelinesRef = useRef(pipelines);
  useEffect(() => {
    draftRef.current = draft;
    pipelinesRef.current = pipelines;
  });

  const commitDraftChange = useCallback(
    (updater: (prev: LeadFormDraftState) => LeadFormDraftState, notice?: string) => {
      setDraft((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        setUndoStack((u) => [...u.slice(-29), prev]);
        setRedoStack([]);
        setDirty(true);
        if (notice !== undefined) setAiNotice(notice);
        return next;
      });
    },
    [],
  );

  const handleSelectSavedForm = (formId: Id<"crmLeadForms">) => {
    const found = forms?.find((f) => f._id === formId);
    if (!found) return;
    setSelectedFormId(found._id);
    setDraft(docToDraft(found, pipelines));
    setUndoStack([]);
    setRedoStack([]);
    setDirty(false);
    setAiNotice(null);
    setPreviewValues({});
    setPreviewSubmitNote(null);
  };

  const handleStartStarter = (kind: "form" | "quote_calculator") => {
    const next = createStarterDraft(kind, pipelines);
    setSelectedFormId(null);
    setDraft(next);
    setUndoStack([]);
    setRedoStack([]);
    setDirty(true);
    setAiNotice(
      kind === "quote_calculator"
        ? "Quote Widget starter ready — chat on the right or drop a screenshot to customize!"
        : "Blank Lead Form ready — chat on the right or drop a screenshot to design it!",
    );
    setPreviewValues({});
    setPreviewSubmitNote(null);
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || !draft) return;
    const previous = undoStack[undoStack.length - 1]!;
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, draft]);
    setDraft(previous);
    setDirty(true);
    setPreviewSubmitNote(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !draft) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, draft]);
    setDraft(next);
    setDirty(true);
    setPreviewSubmitNote(null);
  };

  // Register Center-Pane Build Control target for the Unified Multi-Agent Chat
  useEffect(() => {
    if (!bridge) return;
    return bridge.registerBuildTarget({
      id: `crm-forms-${workspaceId}`,
      tab: "crm-forms",
      label: "CRM Forms & Quote Studio",
      applyPatch: (rawPatch) => {
        const patch = rawPatch as CrmFormPatchPayload;
        const before =
          draftRef.current ??
          createStarterDraft(
            patch.design?.mode === "quote_calculator" ? "quote_calculator" : "form",
            pipelinesRef.current,
          );
        const after = applyPatchToDraft(before, patch);
        setDraft(after);
        setUndoStack((u) => [...u.slice(-29), before]);
        setRedoStack([]);
        setDirty(true);
        setPreviewSubmitNote(null);
        setAiNotice(patch.summary || "AI updated your Form Studio preview.");
        toast.success("Updated Form Studio from AI Team Chat");
        return () => {
          setDraft(before);
          setDirty(true);
        };
      },
    });
  }, [bridge, workspaceId]);

  const activePipeline = useMemo(
    () => pipelines?.find((p) => p._id === draft?.pipelineId) ?? pipelines?.[0] ?? null,
    [pipelines, draft?.pipelineId],
  );

  const activeStage = useMemo(
    () =>
      activePipeline?.stages.find((s) => s.id === draft?.stageId) ??
      activePipeline?.stages[0] ??
      null,
    [activePipeline, draft?.stageId],
  );

  // Sync live Form Studio context up to GrowthCrmPage -> Unified Multi-Agent Right Pane
  useEffect(() => {
    if (!onStudioContextChange) return;
    if (!draft) {
      onStudioContextChange(
        `Active Screen: CRM Forms & Quote Studio (no form selected yet, ${forms?.length ?? 0} saved forms). If the user asks to create a form or quote widget or uploads a screenshot, call design_crm_form immediately.`,
      );
      return;
    }
    onStudioContextChange(
      buildStudioContextSummary(
        draft,
        dirty,
        forms?.length ?? 0,
        activePipeline?.name,
        activeStage?.name,
      ),
    );
  }, [
    onStudioContextChange,
    draft,
    dirty,
    forms?.length,
    activePipeline?.name,
    activeStage?.name,
  ]);

  const handleSave = async (statusOverride?: "active" | "paused") => {
    if (!draft) return;
    const pipelineId = (draft.pipelineId || activePipeline?._id || "") as Id<"crmPipelines">;
    const stageId = draft.stageId || activeStage?.id || "";
    if (!pipelineId || !stageId) {
      toast.error("Please choose a target Pipeline & Stage in Routing");
      return;
    }

    setSaving(true);
    try {
      const nextStatus = statusOverride ?? draft.status;
      const savedId = await upsertLeadForm({
        workspaceId,
        formId: draft.formId,
        name: draft.name,
        slug: draft.slug,
        title: draft.title.trim() || undefined,
        description: draft.description.trim() || undefined,
        status: nextStatus,
        pipelineId,
        stageId,
        fields: draft.fields.map((f) => ({
          id: f.id,
          label: f.label,
          type: f.type,
          required: f.required,
          placeholder: f.placeholder?.trim() || undefined,
          options:
            f.type === "select" || f.type === "radio"
              ? f.options
              : undefined,
          mapTo: f.mapTo ?? "none",
          ...(f.helpText?.trim() ? { helpText: f.helpText.trim() } : {}),
          ...(f.defaultValue !== undefined ? { defaultValue: f.defaultValue } : {}),
          ...(f.min !== undefined ? { min: f.min } : {}),
          ...(f.max !== undefined ? { max: f.max } : {}),
          ...(f.step !== undefined ? { step: f.step } : {}),
          ...(f.unitLabel?.trim() ? { unitLabel: f.unitLabel.trim() } : {}),
          ...(f.pricingMode ? { pricingMode: f.pricingMode } : {}),
          ...(f.unitPrice !== undefined ? { unitPrice: f.unitPrice } : {}),
          ...(f.optionPrices && Object.keys(f.optionPrices).length > 0
            ? { optionPrices: f.optionPrices }
            : {}),
        })),
        design: draft.design,
        submitButtonText: draft.submitButtonText.trim() || undefined,
        afterSubmitAction: draft.afterSubmitAction,
        successMessage: draft.successMessage.trim() || undefined,
        redirectUrl:
          draft.afterSubmitAction === "redirect"
            ? draft.redirectUrl.trim() || undefined
            : undefined,
        whatsappNumber:
          draft.afterSubmitAction === "whatsapp"
            ? sanitizePhoneOptional(draft.whatsappNumber)
            : undefined,
        whatsappMessageTemplate:
          draft.afterSubmitAction === "whatsapp"
            ? draft.whatsappMessageTemplate.trim() || undefined
            : undefined,
      });

      setSelectedFormId(savedId);
      setDraft((prev) =>
        prev ? { ...prev, formId: savedId, status: nextStatus } : prev,
      );
      setDirty(false);
      setAiNotice(null);
      toast.success(
        draft.formId
          ? `Saved "${draft.name}" — live at /f/${draft.slug}`
          : `Created & saved "${draft.name}" at /f/${draft.slug}`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not save form"));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = (checked: boolean) => {
    if (!draft) return;
    const nextStatus = checked ? "active" : "paused";
    if (!dirty && draft.formId) {
      void handleSave(nextStatus);
    } else {
      commitDraftChange((prev) => ({ ...prev, status: nextStatus }));
    }
  };

  const handleDelete = async () => {
    if (!draft?.formId) {
      setDraft(null);
      setDirty(false);
      setSelectedFormId(null);
      return;
    }
    try {
      await deleteLeadForm({ workspaceId, formId: draft.formId });
      toast.success("Form deleted");
      setDraft(null);
      setDirty(false);
      setAiNotice(null);
      setSelectedFormId(null);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete form"));
    }
  };

  const handleCopyLink = async () => {
    if (!draft?.slug) return;
    const url = `${window.location.origin}/f/${draft.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Public form URL copied");
    } catch {
      toast.error("Could not copy URL");
    }
  };

  const embedSnippet = useMemo(() => {
    if (!draft?.slug) return "";
    const iframeId = `omni-form-${draft.slug}`;
    const src = `${window.location.origin}/f/${draft.slug}?embed=1`;
    return `<iframe id="${iframeId}" src="${src}" style="width:100%;border:0;min-height:420px;" loading="lazy"></iframe>
<script>
  (function () {
    var frame = document.getElementById("${iframeId}");
    if (frame && window.location.search) {
      var p = new URLSearchParams(window.location.search);
      var u = new URL(frame.src);
      ["utm_source", "utm_medium", "utm_campaign", "fbclid", "gclid"].forEach(function (k) {
        var v = p.get(k);
        if (v) u.searchParams.set(k, v);
      });
      frame.src = u.toString();
    }
    window.addEventListener("message", function (e) {
      if (e.data && e.data.type === "omni-form-resize" && typeof e.data.height === "number") {
        var f = document.getElementById("${iframeId}");
        if (f) f.style.height = e.data.height + "px";
      }
    });
  })();
</script>`;
  }, [draft?.slug]);

  const handlePreviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const quote = calculateFormQuote(
      { fields: draft.fields, design: draft.design },
      previewValues,
    );
    const est = formatQuoteEstimateText(quote);
    const stageLabel = activeStage?.name ?? "Pipeline";
    setPreviewSubmitNote(
      est
        ? `Test submit passed! Live submissions create a Contact in "${stageLabel}" with Deal Value ${est}.`
        : `Test submit passed! Live submissions create a Contact in "${stageLabel}".`,
    );
  };

  if (forms === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6 text-primary" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted/20">
      {/* Minimal Studio Top Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-background px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Select
            value={draft ? (draft.formId ?? "__draft__") : ""}
            onValueChange={(val) => {
              if (val === "__new_form__") {
                handleStartStarter("form");
              } else if (val === "__new_quote__") {
                handleStartStarter("quote_calculator");
              } else if (val && val !== "__draft__") {
                handleSelectSavedForm(val as Id<"crmLeadForms">);
              }
            }}
          >
            <SelectTrigger
              aria-label="Select or create a form"
              className="h-8 w-[220px] text-xs font-medium sm:w-[250px]"
            >
              <SelectValue placeholder="Choose or create a widget" />
            </SelectTrigger>
            <SelectContent>
              {forms.map((f) => (
                <SelectItem key={f._id} value={f._id}>
                  <span className="flex items-center gap-1.5">
                    <span className="truncate">{f.name}</span>
                    {f.isDemo && (
                      <span className="rounded bg-amber-500/15 px-1 text-[10px] text-amber-700 dark:text-amber-300">
                        Demo
                      </span>
                    )}
                  </span>
                </SelectItem>
              ))}
              {draft && !draft.formId && (
                <SelectItem value="__draft__">
                  {draft.name} (Unsaved Draft)
                </SelectItem>
              )}
              <SelectItem value="__new_form__">+ New Lead Form</SelectItem>
              <SelectItem value="__new_quote__">+ New Quote Calculator</SelectItem>
            </SelectContent>
          </Select>

          {activeSavedForm?.isDemo && (
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
            >
              Demo
            </Badge>
          )}

          {draft &&
            (renamingTitle ? (
              <Input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = titleDraft.trim();
                  if (trimmed && trimmed !== draft.name) {
                    commitDraftChange((prev) => ({ ...prev, name: trimmed }));
                  }
                  setRenamingTitle(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.currentTarget.blur();
                  } else if (e.key === "Escape") {
                    setRenamingTitle(false);
                  }
                }}
                aria-label="Form title"
                className="h-7 w-44 text-xs"
              />
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setTitleDraft(draft.name);
                  setRenamingTitle(true);
                }}
                title="Click to rename form"
                className="h-7 cursor-pointer gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Pencil className="size-3" />
                <span className="hidden sm:inline">Rename</span>
              </Button>
            ))}

          {draft && (
            <span className="hidden font-mono text-[11px] text-muted-foreground md:inline">
              /f/{draft.slug}
            </span>
          )}
        </div>

        {draft ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Desktop / Mobile Viewport Toggle */}
            <div className="flex items-center rounded-md border bg-muted/40 p-0.5">
              <button
                type="button"
                aria-label="Desktop preview"
                title="Desktop view"
                onClick={() => setViewport("desktop")}
                className={cn(
                  "cursor-pointer rounded px-2 py-1 transition",
                  viewport === "desktop"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Monitor className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="Mobile preview"
                title="Mobile view"
                onClick={() => setViewport("mobile")}
                className={cn(
                  "cursor-pointer rounded px-2 py-1 transition",
                  viewport === "mobile"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Smartphone className="size-3.5" />
              </button>
            </div>

            {/* Undo / Redo */}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo"
              aria-label="Undo change"
              className="size-8 cursor-pointer"
            >
              <Undo2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo"
              aria-label="Redo change"
              className="size-8 cursor-pointer"
            >
              <Redo2 className="size-3.5" />
            </Button>

            {/* Routing Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 cursor-pointer gap-1.5 text-xs"
                >
                  <Route className="size-3.5" />
                  <span className="hidden sm:inline">Routing</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 space-y-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold">Lead Routing & Action</p>
                  <p className="text-[11px] text-muted-foreground">
                    Choose where submissions land in CRM.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Pipeline</Label>
                  <Select
                    value={draft.pipelineId}
                    onValueChange={(pid) => {
                      const nextPipeline = pipelines?.find((p) => p._id === pid);
                      commitDraftChange((prev) => ({
                        ...prev,
                        pipelineId: pid,
                        stageId: nextPipeline?.stages[0]?.id ?? "",
                      }));
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(pipelines ?? []).map((p) => (
                        <SelectItem key={p._id} value={p._id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Stage</Label>
                  <Select
                    value={draft.stageId}
                    onValueChange={(sid) =>
                      commitDraftChange((prev) => ({ ...prev, stageId: sid }))
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(activePipeline?.stages ?? []).map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">After Submit</Label>
                  <Select
                    value={draft.afterSubmitAction}
                    onValueChange={(act) =>
                      commitDraftChange((prev) => ({
                        ...prev,
                        afterSubmitAction: act as AfterSubmitAction,
                      }))
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="message">Show Confirmation Message</SelectItem>
                      <SelectItem value="whatsapp">Open WhatsApp</SelectItem>
                      <SelectItem value="redirect">Redirect URL</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {draft.afterSubmitAction === "whatsapp" && (
                  <div className="space-y-2 border-t pt-2">
                    <div className="space-y-1">
                      <Label className="text-xs">WhatsApp Phone</Label>
                      <Input
                        value={draft.whatsappNumber}
                        onChange={(e) =>
                          commitDraftChange((prev) => ({
                            ...prev,
                            whatsappNumber: e.target.value,
                          }))
                        }
                        placeholder="628123456789"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">
                        Prefilled Message (supports <code>{"{{name}}"}</code> &{" "}
                        <code>{"{{estimate}}"}</code>)
                      </Label>
                      <Input
                        value={draft.whatsappMessageTemplate}
                        onChange={(e) =>
                          commitDraftChange((prev) => ({
                            ...prev,
                            whatsappMessageTemplate: e.target.value,
                          }))
                        }
                        placeholder="Hi! Estimate: {{estimate}}"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                )}
                {draft.afterSubmitAction === "redirect" && (
                  <div className="space-y-1 border-t pt-2">
                    <Label className="text-xs">Redirect URL</Label>
                    <Input
                      value={draft.redirectUrl}
                      onChange={(e) =>
                        commitDraftChange((prev) => ({
                          ...prev,
                          redirectUrl: e.target.value,
                        }))
                      }
                      placeholder="https://example.com/thank-you"
                      className="h-8 text-xs"
                    />
                  </div>
                )}
              </PopoverContent>
            </Popover>

            {/* Publish / Pause Switch */}
            <div className="flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1">
              <Switch
                id="studio-active-switch"
                checked={draft.status === "active"}
                onCheckedChange={handleToggleStatus}
                aria-label="Publish form"
              />
              <Label htmlFor="studio-active-switch" className="cursor-pointer text-xs">
                {draft.status === "active" ? "Live" : "Paused"}
              </Label>
            </div>

            {/* Primary Save Button */}
            <Button
              type="button"
              size="sm"
              disabled={saving || (!dirty && Boolean(draft.formId))}
              onClick={() => void handleSave()}
              variant={dirty || !draft.formId ? "default" : "outline"}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              {saving ? (
                <Spinner className="size-3.5" />
              ) : dirty || !draft.formId ? (
                <Save className="size-3.5" />
              ) : (
                <Check className="size-3.5 text-emerald-500" />
              )}
              <span>{dirty || !draft.formId ? "Save Form" : "Saved"}</span>
            </Button>

            {/* Prominent Edit Fields button */}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setManualOpen(true)}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Pencil className="size-3.5" />
              <span>Edit Fields</span>
            </Button>

            {/* Share / Copy / More */}
            {draft.formId && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopyLink()}
                  className="h-8 cursor-pointer gap-1.5 text-xs"
                >
                  <Copy className="size-3.5" />
                  <span className="hidden lg:inline">Copy Link</span>
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  asChild
                  className="size-8"
                  title={`Open /f/${draft.slug}`}
                  aria-label={`Open /f/${draft.slug}`}
                >
                  <a
                    href={`/f/${draft.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                </Button>
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 cursor-pointer"
                  aria-label="More studio actions"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-xs"
                  onSelect={() => setManualOpen(true)}
                >
                  <Pencil className="size-3.5" />
                  <span>Manual Form & Pricing Editor</span>
                </DropdownMenuItem>
                {draft.formId && (
                  <DropdownMenuItem
                    className="cursor-pointer gap-2 text-xs"
                    onSelect={() => setEmbedOpen(true)}
                  >
                    <Code2 className="size-3.5" />
                    <span>Website Embed Code</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-xs text-destructive focus:text-destructive"
                  onSelect={() => setDeleteOpen(true)}
                >
                  <Trash2 className="size-3.5" />
                  <span>{draft.formId ? "Delete Form" : "Discard Draft"}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleStartStarter("form")}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Plus className="size-3.5" />
              <span>Lead Form</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => handleStartStarter("quote_calculator")}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Calculator className="size-3.5" />
              <span>Quote Widget</span>
            </Button>
          </div>
        )}
      </div>

      {/* Live Interactive Stage */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
        {!draft ? (
          <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-10 text-center">
            <Card className="w-full border-dashed">
              <CardContent className="flex flex-col items-center gap-4 py-10">
                <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Sparkles className="size-6" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-lg font-semibold">
                    Talk-to-Design Forms & Quote Widgets
                  </h3>
                  <p className="mx-auto max-w-md text-sm text-muted-foreground">
                    Upload a screenshot or chat with your AI team in the right pane to build an interactive form or instant price calculator — or pick a starter below.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleStartStarter("form")}
                    className="cursor-pointer gap-1.5"
                  >
                    <FileText className="size-4" />
                    <span>Blank Lead Form</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleStartStarter("quote_calculator")}
                    className="cursor-pointer gap-1.5"
                  >
                    <Calculator className="size-4" />
                    <span>Interactive Quote Calculator</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col items-center gap-4">
            {aiNotice && (
              <div className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2 text-xs">
                <span className="flex items-center gap-2 font-medium text-foreground">
                  <Sparkles className="size-3.5 shrink-0 text-primary" />
                  <span>{aiNotice}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {undoStack.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={handleUndo}
                      className="h-6 cursor-pointer px-2 text-xs"
                    >
                      Undo
                    </Button>
                  )}
                  {dirty && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSave()}
                      disabled={saving}
                      className="h-6 cursor-pointer px-2.5 text-xs"
                    >
                      Save to Live URL
                    </Button>
                  )}
                </div>
              </div>
            )}

            {previewSubmitNote && (
              <div className="w-full max-w-2xl rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                {previewSubmitNote}
              </div>
            )}

            <div
              className={cn(
                "w-full transition-all",
                viewport === "mobile"
                  ? "max-w-[390px] rounded-[28px] border-4 border-foreground/15 bg-background p-3 shadow-lg"
                  : "max-w-2xl",
              )}
            >
              <LeadFormRenderer
                title={draft.title || draft.name}
                description={draft.description}
                fields={draft.fields}
                design={draft.design}
                submitButtonText={draft.submitButtonText}
                values={previewValues}
                onChange={(fid, next) => {
                  setPreviewSubmitNote(null);
                  setPreviewValues((prev) => ({ ...prev, [fid]: next }));
                }}
                onSubmit={handlePreviewSubmit}
                previewMode
                forceCompactViewport={viewport === "mobile"}
              />
            </div>

            {activeSavedForm && (
              <p className="text-xs text-muted-foreground">
                {activeSavedForm.submissionsCount} real{" "}
                {activeSavedForm.submissionsCount === 1 ? "submission" : "submissions"} · Routes to{" "}
                <span className="font-medium text-foreground">
                  {activePipeline?.name ?? "Default"} → {activeStage?.name ?? "First Stage"}
                </span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Fallback Manual Tweaks Modal */}
      {draft && (
        <FormManualDialog
          open={manualOpen}
          onOpenChange={setManualOpen}
          draft={draft}
          onChangeDraft={(updater) => commitDraftChange(updater)}
          onSave={handleSave}
          saving={saving}
        />
      )}

      {/* Embed Code Dialog */}
      <Dialog open={embedOpen} onOpenChange={setEmbedOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Embed Lead Form or Quote Widget</DialogTitle>
            <DialogDescription>
              Paste this snippet into your website HTML. The script automatically resizes to fit.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            readOnly
            value={embedSnippet}
            rows={8}
            className="font-mono text-xs"
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEmbedOpen(false)}
            >
              Close
            </Button>
            <Button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(embedSnippet).then(
                  () => toast.success("Embed code copied"),
                  () => toast.error("Could not copy embed code"),
                );
              }}
              className="cursor-pointer gap-1.5"
            >
              <Copy className="size-3.5" />
              Copy Code
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Safe Deletion Confirmation */}
      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={draft?.formId ? `Delete "${draft.name}"?` : "Discard unsaved draft?"}
        description={
          draft?.formId
            ? "The public /f/ link will stop working immediately. Existing contacts already captured are kept."
            : "Your unsaved form draft will be discarded."
        }
        confirmLabel={draft?.formId ? "Delete Form" : "Discard"}
        onConfirm={handleDelete}
      />
    </div>
  );
}
