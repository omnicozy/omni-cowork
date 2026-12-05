import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type {
  CrmFormFieldMapTo,
  CrmFormFieldSpec,
  CrmFormFieldType,
  CrmFormPricingMode,
} from "@/convex/lib/crm_form_calc.ts";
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
import { slugifyFormName, type LeadFormDraftState } from "./form-studio-types.ts";

function formatOptionsWithPrices(field: CrmFormFieldSpec): string {
  return (field.options ?? [])
    .map((opt) => {
      const price = field.optionPrices?.[opt];
      return typeof price === "number" && Number.isFinite(price)
        ? `${opt}=${price}`
        : opt;
    })
    .join(", ");
}

function parseOptionsWithPrices(raw: string): {
  options: string[];
  optionPrices?: Record<string, number>;
} {
  const options: string[] = [];
  const optionPrices: Record<string, number> = {};
  for (const token of raw.split(",")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.lastIndexOf("=");
    if (eqIdx > 0) {
      const label = trimmed.slice(0, eqIdx).trim();
      const num = Number(trimmed.slice(eqIdx + 1).trim());
      if (label) {
        options.push(label);
        if (Number.isFinite(num) && num >= 0) {
          optionPrices[label] = num;
        }
        continue;
      }
    }
    options.push(trimmed);
  }
  return {
    options,
    optionPrices: Object.keys(optionPrices).length > 0 ? optionPrices : undefined,
  };
}

export default function FormManualDialog({
  open,
  onOpenChange,
  draft,
  onChangeDraft,
  onSave,
  saving,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: LeadFormDraftState;
  onChangeDraft: (updater: (prev: LeadFormDraftState) => LeadFormDraftState) => void;
  onSave: () => Promise<void>;
  saving: boolean;
}) {
  const updateField = (index: number, patch: Partial<CrmFormFieldSpec>) => {
    onChangeDraft((prev) => ({
      ...prev,
      fields: prev.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)),
    }));
  };

  const addField = () => {
    onChangeDraft((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          id: `field_${Date.now()}_${prev.fields.length + 1}`,
          label: "New Question",
          type: "text",
          required: false,
          placeholder: "",
          mapTo: "none",
        },
      ],
    }));
  };

  const moveField = (index: number, delta: -1 | 1) => {
    onChangeDraft((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.fields.length) return prev;
      const next = [...prev.fields];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return { ...prev, fields: next };
    });
  };

  const removeField = (index: number) => {
    onChangeDraft((prev) => ({
      ...prev,
      fields: prev.fields.filter((_, i) => i !== index),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Manual Form & Quote Editor</DialogTitle>
          <DialogDescription>
            Fine-tune copy, fields, visual styling, or pricing rules directly (or just ask your AI team on the right).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="manual-form-name">Internal Name</Label>
              <Input
                id="manual-form-name"
                value={draft.name}
                onChange={(e) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    name: e.target.value,
                    slug: prev.formId ? prev.slug : slugifyFormName(e.target.value) || prev.slug,
                  }))
                }
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-form-slug">Link URL (/f/...)</Label>
              <Input
                id="manual-form-slug"
                value={draft.slug}
                onChange={(e) =>
                  onChangeDraft((prev) => ({ ...prev, slug: e.target.value }))
                }
                required
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="manual-form-title">Public Headline</Label>
              <Input
                id="manual-form-title"
                value={draft.title}
                onChange={(e) =>
                  onChangeDraft((prev) => ({ ...prev, title: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="manual-form-desc">Description</Label>
              <Textarea
                id="manual-form-desc"
                rows={2}
                value={draft.description}
                onChange={(e) =>
                  onChangeDraft((prev) => ({ ...prev, description: e.target.value }))
                }
              />
            </div>
          </div>

          {/* Visual Theme & Quote Settings */}
          <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Widget Mode</Label>
              <Select
                value={draft.design.mode ?? "form"}
                onValueChange={(v) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    design: { ...prev.design, mode: v as "form" | "quote_calculator" },
                  }))
                }
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="form">Lead Form</SelectItem>
                  <SelectItem value="quote_calculator">Quote Calculator</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Layout</Label>
              <Select
                value={draft.design.layout ?? "centered"}
                onValueChange={(v) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    design: {
                      ...prev.design,
                      layout: v as "centered" | "split_hero" | "compact",
                    },
                  }))
                }
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="centered">Centered</SelectItem>
                  <SelectItem value="split_hero">Split Hero</SelectItem>
                  <SelectItem value="compact">Compact</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Surface Tone</Label>
              <Select
                value={draft.design.surfaceTone ?? "light"}
                onValueChange={(v) =>
                  onChangeDraft((prev) => ({
                    ...prev,
                    design: {
                      ...prev.design,
                      surfaceTone: v as "light" | "dark" | "warm",
                    },
                  }))
                }
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">Clean Light</SelectItem>
                  <SelectItem value="warm">Warm Cream</SelectItem>
                  <SelectItem value="dark">Sleek Dark</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Accent Color</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={draft.design.accentColor ?? "#10b981"}
                  onChange={(e) =>
                    onChangeDraft((prev) => ({
                      ...prev,
                      design: { ...prev.design, accentColor: e.target.value },
                    }))
                  }
                  className="h-8 w-10 cursor-pointer rounded border bg-background p-0.5"
                />
                <Input
                  value={draft.design.accentColor ?? "#10b981"}
                  onChange={(e) =>
                    onChangeDraft((prev) => ({
                      ...prev,
                      design: { ...prev.design, accentColor: e.target.value },
                    }))
                  }
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>
            {draft.design.mode === "quote_calculator" && (
              <>
                <div className="space-y-1">
                  <Label className="text-xs">Currency</Label>
                  <Input
                    value={draft.design.currency ?? "IDR"}
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        design: { ...prev.design, currency: e.target.value.toUpperCase() },
                      }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Base Fee</Label>
                  <Input
                    type="number"
                    min={0}
                    value={draft.design.basePrice ?? 0}
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          basePrice: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Estimate Label</Label>
                  <Input
                    value={draft.design.estimateLabel ?? "Estimated Quote"}
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        design: { ...prev.design, estimateLabel: e.target.value },
                      }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Deposit / DP % (optional)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="e.g. 50"
                    value={draft.design.depositPercent ?? ""}
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          depositPercent: e.target.value
                            ? Math.min(100, Math.max(0, Number(e.target.value) || 0))
                            : undefined,
                        },
                      }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
              </>
            )}
          </div>

          {/* Fields */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Fields</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addField}
                className="h-7 cursor-pointer gap-1 text-xs"
              >
                <Plus className="size-3.5" />
                Add Field
              </Button>
            </div>

            {draft.fields.map((field, index) => (
              <div key={field.id} className="space-y-2 rounded-lg border bg-muted/15 p-3">
                <div className="grid gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <Label className="text-[11px] text-muted-foreground">Label</Label>
                    <Input
                      value={field.label}
                      onChange={(e) => updateField(index, { label: e.target.value })}
                      className="h-8 text-xs"
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Label className="text-[11px] text-muted-foreground">Type</Label>
                    <Select
                      value={field.type}
                      onValueChange={(v) =>
                        updateField(index, { type: v as CrmFormFieldType })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="text">Text</SelectItem>
                        <SelectItem value="phone">Phone</SelectItem>
                        <SelectItem value="email">Email</SelectItem>
                        <SelectItem value="textarea">Long Text</SelectItem>
                        <SelectItem value="select">Dropdown</SelectItem>
                        <SelectItem value="radio">Option Cards</SelectItem>
                        <SelectItem value="number">Number</SelectItem>
                        <SelectItem value="slider">Slider</SelectItem>
                        <SelectItem value="date">Date</SelectItem>
                        <SelectItem value="datetime">Date &amp; Time</SelectItem>
                        <SelectItem value="url">Website URL</SelectItem>
                        <SelectItem value="file">Reference Image / File</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:col-span-3">
                    <Label className="text-[11px] text-muted-foreground">Map To</Label>
                    <Select
                      value={field.mapTo ?? "none"}
                      onValueChange={(v) =>
                        updateField(index, { mapTo: v as CrmFormFieldMapTo })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="name">Name</SelectItem>
                        <SelectItem value="phone">Phone</SelectItem>
                        <SelectItem value="email">Email</SelectItem>
                        <SelectItem value="company">Company</SelectItem>
                        <SelectItem value="notes">Notes</SelectItem>
                        <SelectItem value="none">Custom / Notes</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-end justify-end gap-1 sm:col-span-2">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 cursor-pointer"
                      disabled={index === 0}
                      onClick={() => moveField(index, -1)}
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 cursor-pointer"
                      disabled={index === draft.fields.length - 1}
                      onClick={() => moveField(index, 1)}
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                      disabled={draft.fields.length <= 1}
                      onClick={() => removeField(index)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Pricing Mode</Label>
                    <Select
                      value={field.pricingMode ?? "none"}
                      onValueChange={(v) =>
                        updateField(index, { pricingMode: v as CrmFormPricingMode })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No Pricing</SelectItem>
                        <SelectItem value="fixed_option">Option Prices</SelectItem>
                        <SelectItem value="per_unit">Price Per Unit</SelectItem>
                        <SelectItem value="multiplier">Tier Multiplier</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {field.pricingMode === "per_unit" && (
                    <div>
                      <Label className="text-[11px] text-muted-foreground">
                        Price Per Unit ({field.unitLabel || "unit"})
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        value={field.unitPrice ?? 0}
                        onChange={(e) =>
                          updateField(index, {
                            unitPrice: Number(e.target.value) || 0,
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  )}
                  {(field.type === "select" || field.type === "radio") && (
                    <div className="sm:col-span-2">
                      <Label className="text-[11px] text-muted-foreground">
                        Options (comma-separated, optional <code>=price</code> e.g. <code>Basic=1000, Pro=2500</code>)
                      </Label>
                      <Input
                        defaultValue={formatOptionsWithPrices(field)}
                        onBlur={(e) => {
                          const parsed = parseOptionsWithPrices(e.target.value);
                          updateField(index, parsed);
                        }}
                        className="h-8 text-xs"
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Switch
                    id={`req-${field.id}`}
                    checked={field.required}
                    onCheckedChange={(checked) => updateField(index, { required: checked })}
                  />
                  <Label htmlFor={`req-${field.id}`} className="text-xs font-normal">
                    Required field
                  </Label>
                </div>
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Done
            </Button>
            <Button type="submit" disabled={saving} className="cursor-pointer">
              {saving && <Spinner className="mr-2 size-4" />}
              Save Form
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
