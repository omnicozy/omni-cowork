import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowDown,
  ArrowUp,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Inbox,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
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

type IntakeStatus = "active" | "paused";
type FieldType = "text" | "phone" | "email" | "textarea" | "select" | "number";
type FieldMapTo = "name" | "phone" | "email" | "company" | "notes" | "none";
type AfterSubmitAction = "message" | "redirect" | "whatsapp";

type EditableField = {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  placeholder: string;
  optionsText: string;
  mapTo: FieldMapTo;
};

type LeadFormState = {
  name: string;
  title: string;
  description: string;
  slug: string;
  status: IntakeStatus;
  pipelineId: string;
  stageId: string;
  fields: EditableField[];
  submitButtonText: string;
  afterSubmitAction: AfterSubmitAction;
  successMessage: string;
  redirectUrl: string;
  whatsappNumber: string;
  whatsappMessageTemplate: string;
};

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function createEmptyField(index: number): EditableField {
  return {
    id: `field_${Date.now()}_${index}`,
    label: "",
    type: "text",
    required: false,
    placeholder: "",
    optionsText: "",
    mapTo: "none",
  };
}

function createInitialState(
  form: Doc<"crmLeadForms"> | null,
  pipelines: Doc<"crmPipelines">[] | undefined,
): LeadFormState {
  const defaultPipeline =
    pipelines?.find((p) => p.isDefault) ?? pipelines?.[0];

  if (!form) {
    return {
      name: "",
      title: "",
      description: "",
      slug: "",
      status: "active",
      pipelineId: defaultPipeline?._id ?? "",
      stageId: defaultPipeline?.stages[0]?.id ?? "",
      fields: [
        {
          id: "full_name",
          label: "Full Name",
          type: "text",
          required: true,
          placeholder: "Your full name",
          optionsText: "",
          mapTo: "name",
        },
        {
          id: "phone",
          label: "WhatsApp / Phone",
          type: "phone",
          required: true,
          placeholder: "+62 812...",
          optionsText: "",
          mapTo: "phone",
        },
      ],
      submitButtonText: "Submit",
      afterSubmitAction: "message",
      successMessage: "Thank you! Your information has been submitted.",
      redirectUrl: "",
      whatsappNumber: "",
      whatsappMessageTemplate: "",
    };
  }

  return {
    name: form.name,
    title: form.title ?? "",
    description: form.description ?? "",
    slug: form.slug,
    status: form.status,
    pipelineId: form.pipelineId,
    stageId: form.stageId,
    fields: form.fields.map((f) => ({
      id: f.id,
      label: f.label,
      type: f.type,
      required: f.required,
      placeholder: f.placeholder ?? "",
      optionsText: (f.options ?? []).join(", "),
      mapTo: f.mapTo ?? "none",
    })),
    submitButtonText: form.submitButtonText ?? "Submit",
    afterSubmitAction: form.afterSubmitAction,
    successMessage:
      form.successMessage ?? "Thank you! Your information has been submitted.",
    redirectUrl: form.redirectUrl ?? "",
    whatsappNumber: form.whatsappNumber ?? "",
    whatsappMessageTemplate: form.whatsappMessageTemplate ?? "",
  };
}

export default function FormsTab({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const forms = useQuery(api.crm_intake.listLeadForms, { workspaceId });
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const upsertLeadForm = useMutation(api.crm_intake.upsertLeadForm);
  const deleteLeadForm = useMutation(api.crm_intake.deleteLeadForm);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingForm, setEditingForm] = useState<Doc<"crmLeadForms"> | null>(
    null,
  );
  const [formState, setFormState] = useState<LeadFormState>(() =>
    createInitialState(null, undefined),
  );
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [saving, setSaving] = useState(false);

  const [embedForm, setEmbedForm] = useState<Doc<"crmLeadForms"> | null>(null);

  const selectedPipeline = useMemo(
    () => pipelines?.find((p) => p._id === formState.pipelineId) ?? null,
    [pipelines, formState.pipelineId],
  );

  const openCreateDialog = () => {
    setEditingForm(null);
    setFormState(createInitialState(null, pipelines));
    setSlugManuallyEdited(false);
    setDialogOpen(true);
  };

  const openEditDialog = (form: Doc<"crmLeadForms">) => {
    setEditingForm(form);
    setFormState(createInitialState(form, pipelines));
    setSlugManuallyEdited(true);
    setDialogOpen(true);
  };

  const handleCopyLink = async (slug: string) => {
    const url = `${window.location.origin}/f/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Form URL copied to clipboard");
    } catch {
      toast.error("Could not copy URL");
    }
  };

  const embedSnippet = useMemo(() => {
    if (!embedForm) return "";
    const iframeId = `omni-form-${embedForm.slug}`;
    const src = `${window.location.origin}/f/${embedForm.slug}?embed=1`;
    return `<iframe id="${iframeId}" src="${src}" style="width:100%;border:0;min-height:380px;" loading="lazy"></iframe>
<script>
  window.addEventListener("message", function (e) {
    if (e.data && e.data.type === "omni-form-resize" && typeof e.data.height === "number") {
      var frame = document.getElementById("${iframeId}");
      if (frame) frame.style.height = e.data.height + "px";
    }
  });
</script>`;
  }, [embedForm]);

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      toast.success("Embed code copied to clipboard");
    } catch {
      toast.error("Could not copy embed code");
    }
  };

  const handleNameChange = (name: string) => {
    setFormState((prev) => ({
      ...prev,
      name,
      slug: slugManuallyEdited ? prev.slug : slugify(name),
    }));
  };

  const handlePipelineChange = (pipelineId: string) => {
    const pipeline = pipelines?.find((p) => p._id === pipelineId);
    setFormState((prev) => ({
      ...prev,
      pipelineId,
      stageId: pipeline?.stages[0]?.id ?? "",
    }));
  };

  const handleFieldChange = (index: number, patch: Partial<EditableField>) => {
    setFormState((prev) => ({
      ...prev,
      fields: prev.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)),
    }));
  };

  const handleAddField = () => {
    setFormState((prev) => ({
      ...prev,
      fields: [...prev.fields, createEmptyField(prev.fields.length + 1)],
    }));
  };

  const handleRemoveField = (index: number) => {
    setFormState((prev) => ({
      ...prev,
      fields: prev.fields.filter((_, i) => i !== index),
    }));
  };

  const handleMoveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setFormState((prev) => {
      if (target < 0 || target >= prev.fields.length) return prev;
      const next = [...prev.fields];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return { ...prev, fields: next };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.pipelineId || !formState.stageId) {
      toast.error("Please select a target pipeline and stage");
      return;
    }

    setSaving(true);
    try {
      await upsertLeadForm({
        workspaceId,
        formId: editingForm?._id,
        name: formState.name,
        slug: formState.slug,
        title: formState.title.trim() || undefined,
        description: formState.description.trim() || undefined,
        status: formState.status,
        pipelineId: formState.pipelineId as Id<"crmPipelines">,
        stageId: formState.stageId,
        fields: formState.fields.map((f) => ({
          id: f.id,
          label: f.label,
          type: f.type,
          required: f.required,
          placeholder: f.placeholder.trim() || undefined,
          options:
            f.type === "select"
              ? f.optionsText
                  .split(",")
                  .map((o) => o.trim())
                  .filter(Boolean)
              : undefined,
          mapTo: f.mapTo,
        })),
        submitButtonText: formState.submitButtonText.trim() || undefined,
        afterSubmitAction: formState.afterSubmitAction,
        successMessage: formState.successMessage.trim() || undefined,
        redirectUrl:
          formState.afterSubmitAction === "redirect"
            ? formState.redirectUrl.trim() || undefined
            : undefined,
        whatsappNumber:
          formState.afterSubmitAction === "whatsapp"
            ? formState.whatsappNumber.trim() || undefined
            : undefined,
        whatsappMessageTemplate:
          formState.afterSubmitAction === "whatsapp"
            ? formState.whatsappMessageTemplate.trim() || undefined
            : undefined,
      });

      toast.success(editingForm ? "Lead form updated" : "Lead form created");
      setDialogOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save lead form"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (formId: Id<"crmLeadForms">) => {
    try {
      await deleteLeadForm({ workspaceId, formId });
      toast.success("Lead form deleted");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete lead form"));
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Embeddable Lead Forms</h2>
          <p className="text-sm text-muted-foreground">
            Build public <code className="text-xs">/f/slug</code> forms and
            embed them on any website to capture leads directly into your
            pipeline.
          </p>
        </div>
        <Button onClick={openCreateDialog} className="cursor-pointer gap-1.5">
          <Plus className="size-4" />
          <span>New Lead Form</span>
        </Button>
      </div>

      {forms === undefined ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="size-6 text-primary" />
        </div>
      ) : forms.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <FileText className="size-5" />
            </div>
            <div className="space-y-1">
              <p className="font-medium">No lead forms yet</p>
              <p className="text-sm text-muted-foreground">
                Create your first lead capture form to embed on landing pages or
                share directly.
              </p>
            </div>
            <Button
              onClick={openCreateDialog}
              variant="outline"
              className="mt-1 cursor-pointer gap-1.5"
            >
              <Plus className="size-4" />
              <span>Create Lead Form</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {forms.map((form) => (
            <Card key={form._id} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="truncate text-base">
                      {form.name}
                    </CardTitle>
                    <CardDescription className="truncate font-mono text-xs">
                      /f/{form.slug}
                    </CardDescription>
                  </div>
                  <Badge
                    variant={form.status === "active" ? "default" : "secondary"}
                    className="shrink-0 capitalize"
                  >
                    {form.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Inbox className="size-3.5" />
                    {form.submissionsCount} submissions
                  </span>
                  <span>{form.fields.length} fields</span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="cursor-pointer gap-1.5"
                      onClick={() => void handleCopyLink(form.slug)}
                    >
                      <Copy className="size-3.5" />
                      <span>Copy Link</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="cursor-pointer gap-1.5"
                      onClick={() => setEmbedForm(form)}
                    >
                      <Code2 className="size-3.5" />
                      <span>Embed</span>
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      asChild
                      aria-label={`Open /f/${form.slug}`}
                    >
                      <a
                        href={`/f/${form.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="size-4" />
                      </a>
                    </Button>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${form.name}`}
                      className="cursor-pointer"
                      onClick={() => openEditDialog(form)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <ConfirmDeleteButton
                      itemName={form.name}
                      itemType="lead form"
                      onConfirm={() => handleDelete(form._id)}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Embed Code Dialog */}
      <Dialog
        open={Boolean(embedForm)}
        onOpenChange={(open) => !open && setEmbedForm(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Embed Lead Form</DialogTitle>
            <DialogDescription>
              Paste this snippet into your website HTML. The script
              automatically resizes the iframe to fit the form.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              readOnly
              value={embedSnippet}
              rows={8}
              className="font-mono text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEmbedForm(null)}
            >
              Close
            </Button>
            <Button
              type="button"
              onClick={() => void handleCopyEmbed()}
              className="cursor-pointer gap-1.5"
            >
              <Copy className="size-4" />
              <span>Copy Embed Code</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Lead Form Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingForm ? "Edit Lead Form" : "New Lead Form"}
            </DialogTitle>
            <DialogDescription>
              Design your form fields, CRM contact mapping, and post-submission
              behavior.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="form-name">Form Name (Internal)</Label>
                <Input
                  id="form-name"
                  value={formState.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Website Demo Request"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="form-slug">Slug</Label>
                <div className="flex items-center rounded-md border bg-muted/40 pl-2.5">
                  <span className="text-xs text-muted-foreground">/f/</span>
                  <Input
                    id="form-slug"
                    value={formState.slug}
                    onChange={(e) => {
                      setSlugManuallyEdited(true);
                      setFormState((prev) => ({
                        ...prev,
                        slug: e.target.value,
                      }));
                    }}
                    placeholder="demo-request"
                    className="border-0 bg-transparent shadow-none focus-visible:ring-0"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="form-title">Public Heading (Optional)</Label>
                <Input
                  id="form-title"
                  value={formState.title}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Request a Free Demo"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={formState.status}
                  onValueChange={(val) =>
                    setFormState((prev) => ({
                      ...prev,
                      status: val as IntakeStatus,
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="paused">Paused</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="form-desc">Description (Optional)</Label>
              <Textarea
                id="form-desc"
                value={formState.description}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    description: e.target.value,
                  }))
                }
                rows={2}
                placeholder="Tell visitors what happens after they submit..."
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Target Pipeline</Label>
                <Select
                  value={formState.pipelineId}
                  onValueChange={handlePipelineChange}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select pipeline" />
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
                <Label>Target Stage</Label>
                <Select
                  value={formState.stageId}
                  onValueChange={(val) =>
                    setFormState((prev) => ({ ...prev, stageId: val }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select stage" />
                  </SelectTrigger>
                  <SelectContent>
                    {(selectedPipeline?.stages ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Field Builder */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label>Form Fields</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleAddField}
                  className="cursor-pointer gap-1"
                >
                  <Plus className="size-3.5" />
                  <span>Add Field</span>
                </Button>
              </div>

              <div className="space-y-3">
                {formState.fields.map((field, index) => (
                  <div
                    key={field.id}
                    className="space-y-3 rounded-lg border bg-muted/20 p-3"
                  >
                    <div className="grid gap-2 sm:grid-cols-[1fr_140px_160px_auto]">
                      <Input
                        value={field.label}
                        onChange={(e) =>
                          handleFieldChange(index, { label: e.target.value })
                        }
                        placeholder="Field label"
                        required
                      />
                      <Select
                        value={field.type}
                        onValueChange={(val) =>
                          handleFieldChange(index, { type: val as FieldType })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="text">Text</SelectItem>
                          <SelectItem value="phone">Phone</SelectItem>
                          <SelectItem value="email">Email</SelectItem>
                          <SelectItem value="textarea">Textarea</SelectItem>
                          <SelectItem value="select">Select</SelectItem>
                          <SelectItem value="number">Number</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={field.mapTo}
                        onValueChange={(val) =>
                          handleFieldChange(index, {
                            mapTo: val as FieldMapTo,
                          })
                        }
                      >
                        <SelectTrigger
                          className="w-full"
                          title="Save to contact as"
                        >
                          <SelectValue placeholder="Save to contact as" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="name">Map: Name</SelectItem>
                          <SelectItem value="phone">Map: Phone</SelectItem>
                          <SelectItem value="email">Map: Email</SelectItem>
                          <SelectItem value="company">Map: Company</SelectItem>
                          <SelectItem value="notes">Map: Notes</SelectItem>
                          <SelectItem value="none">Map: None (Notes)</SelectItem>
                        </SelectContent>
                      </Select>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={index === 0}
                          onClick={() => handleMoveField(index, -1)}
                          aria-label="Move field up"
                        >
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={index === formState.fields.length - 1}
                          onClick={() => handleMoveField(index, 1)}
                          aria-label="Move field down"
                        >
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={formState.fields.length <= 1}
                          onClick={() => handleRemoveField(index)}
                          className="text-muted-foreground hover:text-destructive"
                          aria-label="Remove field"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                      <Input
                        value={field.placeholder}
                        onChange={(e) =>
                          handleFieldChange(index, {
                            placeholder: e.target.value,
                          })
                        }
                        placeholder="Placeholder text (optional)"
                      />
                      <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-xs font-medium">
                        <Switch
                          checked={field.required}
                          onCheckedChange={(checked) =>
                            handleFieldChange(index, { required: checked })
                          }
                        />
                        <span>Required</span>
                      </label>
                    </div>

                    {field.type === "select" && (
                      <Input
                        value={field.optionsText}
                        onChange={(e) =>
                          handleFieldChange(index, {
                            optionsText: e.target.value,
                          })
                        }
                        placeholder="Select options (comma-separated, e.g. Starter, Pro, Enterprise)"
                        required
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Submission & After-Submit */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="form-submit-text">Submit Button Text</Label>
                <Input
                  id="form-submit-text"
                  value={formState.submitButtonText}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      submitButtonText: e.target.value,
                    }))
                  }
                  placeholder="Submit"
                />
              </div>

              <div className="space-y-1.5">
                <Label>After-Submit Action</Label>
                <Select
                  value={formState.afterSubmitAction}
                  onValueChange={(val) =>
                    setFormState((prev) => ({
                      ...prev,
                      afterSubmitAction: val as AfterSubmitAction,
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="message">Show Success Message</SelectItem>
                    <SelectItem value="redirect">Redirect to URL</SelectItem>
                    <SelectItem value="whatsapp">
                      Open WhatsApp Chat
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="form-success-msg">Success Message</Label>
              <Input
                id="form-success-msg"
                value={formState.successMessage}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    successMessage: e.target.value,
                  }))
                }
                placeholder="Thank you! Your information has been submitted."
              />
            </div>

            {formState.afterSubmitAction === "redirect" && (
              <div className="space-y-1.5">
                <Label htmlFor="form-redirect-url">Redirect URL</Label>
                <Input
                  id="form-redirect-url"
                  type="url"
                  value={formState.redirectUrl}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      redirectUrl: e.target.value,
                    }))
                  }
                  placeholder="https://example.com/thank-you"
                  required
                />
              </div>
            )}

            {formState.afterSubmitAction === "whatsapp" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="form-wa-phone">WhatsApp Phone</Label>
                  <Input
                    id="form-wa-phone"
                    value={formState.whatsappNumber}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        whatsappNumber: e.target.value,
                      }))
                    }
                    placeholder="628123456789"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="form-wa-msg">
                    WhatsApp Message (Optional)
                  </Label>
                  <Input
                    id="form-wa-msg"
                    value={formState.whatsappMessageTemplate}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        whatsappMessageTemplate: e.target.value,
                      }))
                    }
                    placeholder="Hi! I just submitted the lead form."
                  />
                </div>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="cursor-pointer">
                {saving && <Spinner className="mr-2 size-4" />}
                {editingForm ? "Save Changes" : "Create Form"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
