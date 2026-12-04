import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Copy,
  ExternalLink,
  Link2,
  MousePointerClick,
  Pencil,
  Plus,
  Trash2,
  Users,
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

type RotatorMode = "round_robin" | "random" | "sequential";
type IntakeStatus = "active" | "paused";

type EditableOperator = {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  weight: string;
};

type RotatorFormState = {
  name: string;
  slug: string;
  mode: RotatorMode;
  status: IntakeStatus;
  operators: EditableOperator[];
  messageTemplate: string;
};

const MODE_LABELS: Record<RotatorMode, string> = {
  round_robin: "Round Robin",
  random: "Random",
  sequential: "Sequential",
};

const TEMPLATE_VARIABLES = [
  { token: "[oname]", label: "Operator Name" },
  { token: "[onumber]", label: "Operator Number" },
  { token: "[utm_source]", label: "UTM Source" },
  { token: "[utm_medium]", label: "UTM Medium" },
  { token: "[utm_campaign]", label: "UTM Campaign" },
];

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function createEmptyOperator(index: number): EditableOperator {
  return {
    id: `op_${Date.now()}_${index}`,
    name: "",
    phone: "",
    active: true,
    weight: "1",
  };
}

function createInitialState(link?: Doc<"crmRotatorLinks"> | null): RotatorFormState {
  if (!link) {
    return {
      name: "",
      slug: "",
      mode: "round_robin",
      status: "active",
      operators: [createEmptyOperator(1)],
      messageTemplate:
        "Hi [oname], I'd like to learn more! (Source: [utm_source])",
    };
  }

  return {
    name: link.name,
    slug: link.slug,
    mode: link.mode,
    status: link.status,
    operators: link.operators.map((op, idx) => ({
      id: op.id ?? `op_${idx + 1}`,
      name: op.name,
      phone: op.phone,
      active: op.active ?? true,
      weight: op.weight !== undefined ? String(op.weight) : "1",
    })),
    messageTemplate: link.messageTemplate ?? "",
  };
}

export default function LinksTab({
  workspaceId,
  highlightLabel,
}: {
  workspaceId: Id<"workspaces">;
  highlightLabel?: string | null;
}) {
  const links = useQuery(api.crm_intake.listRotatorLinks, { workspaceId });
  const upsertRotatorLink = useMutation(api.crm_intake.upsertRotatorLink);
  const deleteRotatorLink = useMutation(api.crm_intake.deleteRotatorLink);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<Doc<"crmRotatorLinks"> | null>(
    null,
  );
  const [formState, setFormState] = useState<RotatorFormState>(() =>
    createInitialState(),
  );
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const templateRef = useRef<HTMLTextAreaElement | null>(null);

  const openCreateDialog = () => {
    setEditingLink(null);
    setFormState(createInitialState());
    setSlugManuallyEdited(false);
    setDialogOpen(true);
  };

  const openEditDialog = (link: Doc<"crmRotatorLinks">) => {
    setEditingLink(link);
    setFormState(createInitialState(link));
    setSlugManuallyEdited(true);
    setDialogOpen(true);
  };

  const handleCopyUrl = async (slug: string) => {
    const url = `${window.location.origin}/wa/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Rotator URL copied to clipboard");
    } catch {
      toast.error("Could not copy URL");
    }
  };

  const handleNameChange = (name: string) => {
    setFormState((prev) => ({
      ...prev,
      name,
      slug: slugManuallyEdited ? prev.slug : slugify(name),
    }));
  };

  const handleOperatorChange = (
    index: number,
    patch: Partial<EditableOperator>,
  ) => {
    setFormState((prev) => ({
      ...prev,
      operators: prev.operators.map((op, i) =>
        i === index ? { ...op, ...patch } : op,
      ),
    }));
  };

  const handleAddOperator = () => {
    setFormState((prev) => ({
      ...prev,
      operators: [
        ...prev.operators,
        createEmptyOperator(prev.operators.length + 1),
      ],
    }));
  };

  const handleRemoveOperator = (index: number) => {
    setFormState((prev) => ({
      ...prev,
      operators: prev.operators.filter((_, i) => i !== index),
    }));
  };

  const handleInsertVariable = (token: string) => {
    const el = templateRef.current;
    if (!el) {
      setFormState((prev) => ({
        ...prev,
        messageTemplate: `${prev.messageTemplate}${token}`,
      }));
      return;
    }

    const start = el.selectionStart ?? formState.messageTemplate.length;
    const end = el.selectionEnd ?? start;
    const next =
      formState.messageTemplate.slice(0, start) +
      token +
      formState.messageTemplate.slice(end);

    setFormState((prev) => ({ ...prev, messageTemplate: next }));
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const livePreview = useMemo(() => {
    const sampleOp =
      formState.operators.find((op) => op.active && op.name.trim()) ??
      formState.operators[0];
    const oname = sampleOp?.name.trim() || "Alex";
    const onumber = sampleOp?.phone.replace(/\D/g, "") || "628123456789";

    return formState.messageTemplate
      .replace(/\[oname\]/gi, oname)
      .replace(/\[onumber\]/gi, onumber)
      .replace(/\[utm_source\]/gi, "instagram")
      .replace(/\[utm_medium\]/gi, "cpc")
      .replace(/\[utm_campaign\]/gi, "spring_promo")
      .trim();
  }, [formState.messageTemplate, formState.operators]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await upsertRotatorLink({
        workspaceId,
        rotatorId: editingLink?._id,
        name: formState.name,
        slug: formState.slug,
        mode: formState.mode,
        status: formState.status,
        operators: formState.operators.map((op) => {
          const parsedWeight = Number(op.weight);
          return {
            id: op.id,
            name: op.name,
            phone: op.phone,
            active: op.active,
            weight:
              Number.isFinite(parsedWeight) && parsedWeight > 0
                ? parsedWeight
                : undefined,
          };
        }),
        messageTemplate: formState.messageTemplate.trim() || undefined,
      });
      toast.success(editingLink ? "Rotator link updated" : "Rotator link created");
      setDialogOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save rotator link"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rotatorId: Id<"crmRotatorLinks">) => {
    try {
      await deleteRotatorLink({ workspaceId, rotatorId });
      toast.success("Rotator link deleted");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete rotator link"));
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">WhatsApp Rotator Links</h2>
          <p className="text-sm text-muted-foreground">
            Create short <code className="text-xs">/wa/slug</code> links that
            distribute incoming leads across your sales operators.
          </p>
        </div>
        <Button onClick={openCreateDialog} className="cursor-pointer gap-1.5">
          <Plus className="size-4" />
          <span>New Rotator Link</span>
        </Button>
      </div>

      {links === undefined ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="size-6 text-primary" />
        </div>
      ) : links.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Link2 className="size-5" />
            </div>
            <div className="space-y-1">
              <p className="font-medium">No rotator links yet</p>
              <p className="text-sm text-muted-foreground">
                Create your first WhatsApp rotator link to route clicks to your
                team.
              </p>
            </div>
            <Button
              onClick={openCreateDialog}
              variant="outline"
              className="mt-1 cursor-pointer gap-1.5"
            >
              <Plus className="size-4" />
              <span>Create Rotator Link</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {links.map((link) => {
            const activeCount = link.operators.filter(
              (op) => op.active !== false,
            ).length;
            const isHighlighted = Boolean(
              highlightLabel &&
                link.name.toLowerCase().includes(highlightLabel.toLowerCase()),
            );
            return (
              <Card
                key={link._id}
                className={`flex flex-col justify-between ${
                  isHighlighted ? "ring-2 ring-primary bg-primary/5" : ""
                }`}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <CardTitle className="truncate text-base">
                        {link.name}
                      </CardTitle>
                      <CardDescription className="flex items-center gap-1.5 font-mono text-xs">
                        <span className="truncate">/wa/{link.slug}</span>
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {link.isDemo && (
                        <Badge
                          variant="outline"
                          className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                        >
                          Demo
                        </Badge>
                      )}
                      <Badge
                        variant={
                          link.status === "active" ? "default" : "secondary"
                        }
                        className="shrink-0 capitalize"
                      >
                        {link.status}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline">
                      {MODE_LABELS[link.mode] ?? link.mode}
                    </Badge>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3.5" />
                      {activeCount}/{link.operators.length} active
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MousePointerClick className="size-3.5" />
                      {link.clicks} clicks
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="cursor-pointer gap-1.5"
                        onClick={() => void handleCopyUrl(link.slug)}
                      >
                        <Copy className="size-3.5" />
                        <span>Copy URL</span>
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        asChild
                        aria-label={`Open /wa/${link.slug}`}
                      >
                        <a
                          href={`/wa/${link.slug}`}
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
                        aria-label={`Edit ${link.name}`}
                        className="cursor-pointer"
                        onClick={() => openEditDialog(link)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <ConfirmDeleteButton
                        itemName={link.name}
                        itemType="rotator link"
                        onConfirm={() => handleDelete(link._id)}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingLink ? "Edit Rotator Link" : "New Rotator Link"}
            </DialogTitle>
            <DialogDescription>
              Configure operators, rotation mode, and pre-filled WhatsApp
              message template.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rotator-name">Title</Label>
                <Input
                  id="rotator-name"
                  value={formState.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Sales Team WhatsApp"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rotator-slug">Slug</Label>
                <div className="flex items-center rounded-md border bg-muted/40 pl-2.5">
                  <span className="text-xs text-muted-foreground">/wa/</span>
                  <Input
                    id="rotator-slug"
                    value={formState.slug}
                    onChange={(e) => {
                      setSlugManuallyEdited(true);
                      setFormState((prev) => ({
                        ...prev,
                        slug: e.target.value,
                      }));
                    }}
                    placeholder="sales-team"
                    className="border-0 bg-transparent shadow-none focus-visible:ring-0"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Rotation Mode</Label>
                <Select
                  value={formState.mode}
                  onValueChange={(val) =>
                    setFormState((prev) => ({
                      ...prev,
                      mode: val as RotatorMode,
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="round_robin">Round Robin</SelectItem>
                    <SelectItem value="random">Random</SelectItem>
                    <SelectItem value="sequential">Sequential</SelectItem>
                  </SelectContent>
                </Select>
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

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label>Operators</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleAddOperator}
                  className="cursor-pointer gap-1"
                >
                  <Plus className="size-3.5" />
                  <span>Add Operator</span>
                </Button>
              </div>

              <div className="space-y-2.5">
                {formState.operators.map((op, index) => (
                  <div
                    key={op.id}
                    className="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_80px_auto]"
                  >
                    <Input
                      value={op.name}
                      onChange={(e) =>
                        handleOperatorChange(index, { name: e.target.value })
                      }
                      placeholder="Operator name"
                      required
                    />
                    <Input
                      value={op.phone}
                      onChange={(e) =>
                        handleOperatorChange(index, { phone: e.target.value })
                      }
                      placeholder="Phone (e.g. 628123456789)"
                      required
                    />
                    <Input
                      type="number"
                      min={1}
                      value={op.weight}
                      onChange={(e) =>
                        handleOperatorChange(index, { weight: e.target.value })
                      }
                      placeholder="Priority"
                      title="Priority / weight"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Switch
                        checked={op.active}
                        onCheckedChange={(checked) =>
                          handleOperatorChange(index, { active: checked })
                        }
                        aria-label={`Toggle ${op.name || "operator"} active`}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={formState.operators.length <= 1}
                        onClick={() => handleRemoveOperator(index)}
                        className="cursor-pointer text-muted-foreground hover:text-destructive"
                        aria-label="Remove operator"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rotator-template">Chat Template</Label>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_VARIABLES.map((v) => (
                  <Button
                    key={v.token}
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 cursor-pointer px-2 font-mono text-xs"
                    onClick={() => handleInsertVariable(v.token)}
                    title={`Insert ${v.label}`}
                  >
                    {v.token}
                  </Button>
                ))}
              </div>
              <Textarea
                ref={templateRef}
                id="rotator-template"
                value={formState.messageTemplate}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    messageTemplate: e.target.value,
                  }))
                }
                rows={3}
                placeholder="Hi [oname], I saw your ad on [utm_source]..."
              />
            </div>

            <div className="space-y-1.5 rounded-lg border bg-emerald-500/5 p-3">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Live WhatsApp Message Preview
              </p>
              <p className="whitespace-pre-wrap text-sm">
                {livePreview || (
                  <span className="text-muted-foreground italic">
                    No pre-filled message configured.
                  </span>
                )}
              </p>
            </div>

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
                {editingLink ? "Save Changes" : "Create Link"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
