import { useMemo } from "react";
import { Calculator, CheckCircle2, Sparkles } from "lucide-react";
import {
  calculateFormQuote,
  formatCurrencyAmount,
  formatQuoteEstimateText,
  normalizeHexColor,
  type CrmFormDesignSpec,
  type CrmFormFieldSpec,
} from "@/convex/lib/crm_form_calc.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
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
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";

export type LeadFormRendererProps = {
  title: string;
  description?: string;
  fields: CrmFormFieldSpec[];
  design?: CrmFormDesignSpec;
  submitButtonText?: string;
  values: Record<string, string>;
  onChange: (fieldId: string, nextValue: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  submitting?: boolean;
  submitError?: string | null;
  previewMode?: boolean;
  forceCompactViewport?: boolean;
  className?: string;
};

export default function LeadFormRenderer({
  title,
  description,
  fields,
  design,
  submitButtonText = "Submit",
  values,
  onChange,
  onSubmit,
  submitting = false,
  submitError,
  previewMode = false,
  forceCompactViewport = false,
  className,
}: LeadFormRendererProps) {
  const accent = normalizeHexColor(design?.accentColor, "#10b981");
  const tone = design?.surfaceTone ?? "light";
  const layout =
    forceCompactViewport && design?.layout === "split_hero"
      ? "centered"
      : (design?.layout ?? "centered");

  const quote = useMemo(
    () => calculateFormQuote({ fields, design }, values),
    [fields, design, values],
  );
  const estimateText = formatQuoteEstimateText(quote);

  const surfaceClasses =
    tone === "dark"
      ? "border-slate-800 bg-slate-950 text-slate-50"
      : tone === "warm"
        ? "border-amber-200/80 bg-[#fffcf5] text-stone-900"
        : "border-slate-200 bg-white text-slate-900";

  const mutedTextClass =
    tone === "dark"
      ? "text-slate-300"
      : tone === "warm"
        ? "text-stone-600"
        : "text-slate-600";

  const inputSurfaceClass =
    tone === "dark"
      ? "border-slate-700 bg-slate-900 text-slate-50 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50"
      : tone === "warm"
        ? "border-stone-300 bg-white text-stone-900 placeholder:text-stone-400 dark:border-stone-300 dark:bg-white dark:text-stone-900"
        : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 dark:border-slate-300 dark:bg-white dark:text-slate-900";

  const headerBlock = (
    <div className={cn("space-y-2", layout === "compact" ? "space-y-1" : "space-y-2.5")}>
      {design?.badgeText && (
        <Badge
          variant="outline"
          style={{ borderColor: `${accent}55`, color: accent, backgroundColor: `${accent}14` }}
          className="gap-1 text-[11px] font-medium"
        >
          <Sparkles className="size-3" />
          {design.badgeText}
        </Badge>
      )}
      <h2
        className={cn(
          "font-semibold tracking-tight",
          layout === "compact" ? "text-lg" : "text-xl sm:text-2xl",
        )}
      >
        {title || "Untitled Form"}
      </h2>
      {description && (
        <p className={cn("text-sm leading-relaxed", mutedTextClass)}>
          {description}
        </p>
      )}
      {design?.heroHighlight && (
        <div
          style={{ borderColor: `${accent}44`, backgroundColor: `${accent}10` }}
          className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
        >
          <CheckCircle2 style={{ color: accent }} className="mt-0.5 size-3.5 shrink-0" />
          <span>{design.heroHighlight}</span>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "rounded-2xl border shadow-sm transition-colors",
        surfaceClasses,
        layout === "compact" ? "p-4 sm:p-5" : "p-5 sm:p-7",
        className,
      )}
    >
      <div
        className={cn(
          layout === "split_hero"
            ? "grid gap-6 md:grid-cols-5 md:items-start"
            : "space-y-5",
        )}
      >
        {layout === "split_hero" && (
          <div className="space-y-4 md:col-span-2 md:pt-1">{headerBlock}</div>
        )}

        <div className={cn(layout === "split_hero" ? "md:col-span-3" : "")}>
          {layout !== "split_hero" && <div className="mb-5">{headerBlock}</div>}

          <form onSubmit={onSubmit} className="space-y-4">
            {fields.map((field) => {
              const currentValue =
                values[field.id] ??
                (field.defaultValue !== undefined ? String(field.defaultValue) : "");

              if (field.type === "slider") {
                const min = field.min ?? 1;
                const max = field.max ?? 100;
                const step = field.step ?? 1;
                const numeric =
                  currentValue !== "" && Number.isFinite(Number(currentValue))
                    ? Number(currentValue)
                    : min;

                return (
                  <div key={field.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={`field-${field.id}`} className="text-sm font-medium">
                        {field.label}
                        {field.required && <span className="ml-0.5 text-destructive">*</span>}
                      </Label>
                      <span
                        style={{ color: accent }}
                        className="text-sm font-semibold tabular-nums"
                      >
                        {numeric}
                        {field.unitLabel ? ` ${field.unitLabel}` : ""}
                      </span>
                    </div>
                    <input
                      id={`field-${field.id}`}
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={numeric}
                      onChange={(e) => onChange(field.id, e.target.value)}
                      style={{ accentColor: accent }}
                      className="h-2 w-full cursor-pointer rounded-lg accent-primary"
                    />
                    <div className={cn("flex justify-between text-[11px]", mutedTextClass)}>
                      <span>
                        {min}
                        {field.unitLabel ? ` ${field.unitLabel}` : ""}
                      </span>
                      {field.helpText && <span>{field.helpText}</span>}
                      <span>
                        {max}
                        {field.unitLabel ? ` ${field.unitLabel}` : ""}
                      </span>
                    </div>
                  </div>
                );
              }

              if (field.type === "radio") {
                return (
                  <div key={field.id} className="space-y-2">
                    <Label className="text-sm font-medium">
                      {field.label}
                      {field.required && <span className="ml-0.5 text-destructive">*</span>}
                    </Label>
                    {field.helpText && (
                      <p className={cn("text-xs", mutedTextClass)}>{field.helpText}</p>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(field.options ?? []).map((opt) => {
                        const selected = currentValue === opt;
                        const optPrice = field.optionPrices?.[opt];
                        const priceBadge =
                          typeof optPrice === "number" && Number.isFinite(optPrice)
                            ? field.pricingMode === "multiplier"
                              ? `×${optPrice}`
                              : optPrice > 0
                                ? `+${formatCurrencyAmount(optPrice, quote.currency)}`
                                : "Included"
                            : null;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => onChange(field.id, opt)}
                            style={
                              selected
                                ? { borderColor: accent, backgroundColor: `${accent}16` }
                                : undefined
                            }
                            className={cn(
                              "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition",
                              selected
                                ? "ring-1"
                                : tone === "dark"
                                  ? "border-slate-700 bg-slate-900/70 text-slate-100 hover:border-slate-500"
                                  : tone === "warm"
                                    ? "border-amber-200 bg-white text-stone-900 hover:border-amber-300"
                                    : "border-slate-300 bg-slate-50 text-slate-900 hover:border-slate-400 hover:bg-slate-100",
                            )}
                          >
                            <span className="truncate">{opt}</span>
                            {priceBadge && (
                              <span
                                style={selected ? { color: accent } : undefined}
                                className={cn(
                                  "shrink-0 text-[11px] font-semibold tabular-nums",
                                  !selected && mutedTextClass,
                                )}
                              >
                                {priceBadge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              return (
                <div key={field.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`field-${field.id}`} className="text-sm font-medium">
                      {field.label}
                      {field.required && <span className="ml-0.5 text-destructive">*</span>}
                    </Label>
                    {field.unitLabel && (
                      <span className={cn("text-xs", mutedTextClass)}>{field.unitLabel}</span>
                    )}
                  </div>
                  {field.type === "textarea" ? (
                    <Textarea
                      id={`field-${field.id}`}
                      required={field.required}
                      rows={3}
                      placeholder={field.placeholder ?? ""}
                      value={currentValue}
                      onChange={(e) => onChange(field.id, e.target.value)}
                      className={inputSurfaceClass}
                    />
                  ) : field.type === "select" ? (
                    <Select
                      value={currentValue}
                      onValueChange={(val) => onChange(field.id, val)}
                    >
                      <SelectTrigger id={`field-${field.id}`} className={inputSurfaceClass}>
                        <SelectValue
                          placeholder={field.placeholder || `Choose ${field.label}`}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {(field.options ?? []).map((opt) => {
                          const optPrice = field.optionPrices?.[opt];
                          const extra =
                            typeof optPrice === "number" && Number.isFinite(optPrice)
                              ? field.pricingMode === "multiplier"
                                ? ` (×${optPrice})`
                                : optPrice > 0
                                  ? ` (+${formatCurrencyAmount(optPrice, quote.currency)})`
                                  : ""
                              : "";
                          return (
                            <SelectItem key={opt} value={opt}>
                              {opt}
                              {extra}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  ) : field.type === "file" ? (
                    <div className="space-y-1.5">
                      <Input
                        id={`field-${field.id}`}
                        type="file"
                        accept="image/*,.pdf"
                        required={field.required && !currentValue}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) {
                            onChange(field.id, "");
                            return;
                          }
                          if (file.size > 1_500_000) {
                            onChange(field.id, `${file.name} (${Math.round(file.size / 1024)} KB)`);
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => {
                            const result = typeof reader.result === "string" ? reader.result : file.name;
                            onChange(field.id, `${file.name}::${result.slice(0, 12000)}`);
                          };
                          if (file.type.startsWith("image/")) {
                            reader.readAsDataURL(file);
                          } else {
                            onChange(field.id, `${file.name} (${Math.round(file.size / 1024)} KB)`);
                          }
                        }}
                        className={cn("cursor-pointer file:mr-2 file:rounded file:border-0 file:bg-primary/10 file:px-2 file:py-0.5 file:text-xs file:font-medium file:text-primary", inputSurfaceClass)}
                      />
                      {currentValue && (
                        <p className={cn("text-[11px]", mutedTextClass)}>
                          Attached: {currentValue.split("::")[0]}
                        </p>
                      )}
                    </div>
                  ) : (
                    <Input
                      id={`field-${field.id}`}
                      type={
                        field.type === "email"
                          ? "email"
                          : field.type === "phone"
                            ? "tel"
                            : field.type === "number"
                              ? "number"
                              : field.type === "date"
                                ? "date"
                                : field.type === "datetime"
                                  ? "datetime-local"
                                  : field.type === "url"
                                    ? "url"
                                    : "text"
                      }
                      min={field.type === "number" ? field.min : undefined}
                      max={field.type === "number" ? field.max : undefined}
                      step={field.type === "number" ? field.step : undefined}
                      required={field.required}
                      placeholder={
                        field.placeholder ??
                        (field.type === "url" ? "https://example.com" : "")
                      }
                      value={currentValue}
                      onChange={(e) => onChange(field.id, e.target.value)}
                      className={inputSurfaceClass}
                    />
                  )}
                  {field.helpText && (
                    <p className={cn("text-[11px]", mutedTextClass)}>{field.helpText}</p>
                  )}
                </div>
              );
            })}

            {quote.enabled && (
              <div
                style={{ borderColor: `${accent}55`, backgroundColor: `${accent}12` }}
                className="space-y-2 rounded-xl border p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <Calculator style={{ color: accent }} className="size-3.5" />
                    {design?.estimateLabel?.trim() || "Estimated Quote"}
                  </span>
                  <span
                    style={{ color: accent }}
                    className="text-base font-bold tabular-nums sm:text-lg"
                  >
                    {estimateText || formatCurrencyAmount(0, quote.currency)}
                  </span>
                </div>
                {design?.showBreakdown !== false && quote.breakdown.length > 0 && (
                  <div
                    className={cn(
                      "space-y-1 border-t pt-2 text-[11px]",
                      tone === "dark" ? "border-slate-800 text-slate-300" : "border-border/60 text-muted-foreground",
                    )}
                  >
                    {quote.breakdown.map((line, i) => (
                      <div key={`${line.label}-${i}`} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {line.label}
                          {line.detail ? ` · ${line.detail}` : ""}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">
                          {formatCurrencyAmount(line.amount, quote.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {submitError && (
              <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {submitError}
              </p>
            )}

            <Button
              type="submit"
              disabled={submitting}
              style={{ backgroundColor: accent, color: "#ffffff" }}
              className="w-full cursor-pointer font-medium hover:opacity-90"
            >
              {submitting ? (
                <>
                  <Spinner className="mr-2 size-4" />
                  Submitting...
                </>
              ) : (
                submitButtonText || (previewMode ? "Test Submit Preview" : "Submit")
              )}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
