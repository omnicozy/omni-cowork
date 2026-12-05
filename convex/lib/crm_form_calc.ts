export type CrmFormFieldType =
  | "text"
  | "phone"
  | "email"
  | "textarea"
  | "select"
  | "radio"
  | "number"
  | "slider"
  | "date"
  | "datetime"
  | "url"
  | "file";

export type CrmFormFieldMapTo =
  | "name"
  | "phone"
  | "email"
  | "company"
  | "notes"
  | "none";

export type CrmFormPricingMode =
  | "none"
  | "fixed_option"
  | "per_unit"
  | "multiplier";

export type CrmFormFieldSpec = {
  id: string;
  label: string;
  type: CrmFormFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[];
  mapTo?: CrmFormFieldMapTo;
  helpText?: string;
  defaultValue?: string | number;
  min?: number;
  max?: number;
  step?: number;
  unitLabel?: string;
  pricingMode?: CrmFormPricingMode;
  unitPrice?: number;
  optionPrices?: Record<string, number>;
};

export type CrmFormDesignSpec = {
  mode?: "form" | "quote_calculator";
  layout?: "centered" | "split_hero" | "compact";
  accentColor?: string;
  surfaceTone?: "light" | "dark" | "warm";
  badgeText?: string;
  heroHighlight?: string;
  currency?: string;
  basePrice?: number;
  estimateLabel?: string;
  estimateRangePercent?: number;
  depositPercent?: number;
  showBreakdown?: boolean;
  designNotes?: string;
};

export type QuoteBreakdownLine = {
  label: string;
  amount: number;
  detail?: string;
};

export type QuoteCalculationResult = {
  enabled: boolean;
  currency: string;
  total: number;
  minTotal: number;
  maxTotal: number;
  breakdown: QuoteBreakdownLine[];
};

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHexColor(
  raw: string | undefined,
  fallback = "#10b981",
): string {
  const trimmed = raw?.trim() ?? "";
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function formatCurrencyAmount(amount: number, currency = "IDR"): string {
  const safeCurrency = currency.trim().toUpperCase() || "IDR";
  const rounded = Math.round(amount);
  try {
    return new Intl.NumberFormat(safeCurrency === "IDR" ? "id-ID" : "en-US", {
      style: "currency",
      currency: safeCurrency,
      maximumFractionDigits: 0,
    }).format(rounded);
  } catch {
    return `${safeCurrency} ${rounded.toLocaleString("en-US")}`;
  }
}

export function calculateFormQuote(
  spec: {
    fields: CrmFormFieldSpec[];
    design?: CrmFormDesignSpec;
  },
  values: Record<string, string | number | boolean | undefined>,
): QuoteCalculationResult {
  const design = spec.design;
  const currency = (design?.currency ?? "IDR").trim().toUpperCase() || "IDR";
  const hasPricingFields = spec.fields.some(
    (f) => f.pricingMode && f.pricingMode !== "none",
  );
  const enabled =
    design?.mode === "quote_calculator" ||
    hasPricingFields ||
    Boolean(design?.basePrice && design.basePrice > 0);

  if (!enabled) {
    return {
      enabled: false,
      currency,
      total: 0,
      minTotal: 0,
      maxTotal: 0,
      breakdown: [],
    };
  }

  const breakdown: QuoteBreakdownLine[] = [];
  let subtotal =
    typeof design?.basePrice === "number" &&
    Number.isFinite(design.basePrice) &&
    design.basePrice > 0
      ? design.basePrice
      : 0;

  if (subtotal > 0) {
    breakdown.push({ label: "Base package", amount: subtotal });
  }

  const multipliers: { label: string; factor: number; option: string }[] = [];

  for (const field of spec.fields) {
    const mode = field.pricingMode ?? "none";
    if (mode === "none") continue;

    const rawVal = values[field.id] ?? field.defaultValue;
    if (rawVal === undefined || rawVal === "") continue;

    if (mode === "per_unit") {
      const qty = typeof rawVal === "number" ? rawVal : Number(rawVal);
      const unitPrice =
        typeof field.unitPrice === "number" && Number.isFinite(field.unitPrice)
          ? field.unitPrice
          : 0;
      if (Number.isFinite(qty) && qty > 0 && unitPrice > 0) {
        const lineAmount = qty * unitPrice;
        subtotal += lineAmount;
        const unit = field.unitLabel?.trim()
          ? ` ${field.unitLabel.trim()}`
          : "";
        breakdown.push({
          label: field.label,
          amount: lineAmount,
          detail: `${qty}${unit} × ${formatCurrencyAmount(unitPrice, currency)}`,
        });
      }
      continue;
    }

    const strVal = String(rawVal).trim();
    if (!strVal || !field.optionPrices) continue;
    const priceVal = field.optionPrices[strVal];
    if (typeof priceVal !== "number" || !Number.isFinite(priceVal)) continue;

    if (mode === "fixed_option") {
      subtotal += priceVal;
      breakdown.push({
        label: field.label,
        amount: priceVal,
        detail: strVal,
      });
    } else if (mode === "multiplier" && priceVal > 0) {
      multipliers.push({ label: field.label, factor: priceVal, option: strVal });
    }
  }

  let total = subtotal;
  for (const m of multipliers) {
    const before = total;
    total = before * m.factor;
    breakdown.push({
      label: `${m.label} (${m.option})`,
      amount: total - before,
      detail: `×${m.factor}`,
    });
  }

  total = Math.max(0, Math.round(total));
  const rangePct =
    typeof design?.estimateRangePercent === "number" &&
    Number.isFinite(design.estimateRangePercent)
      ? Math.min(50, Math.max(0, design.estimateRangePercent))
      : 0;
  const minTotal =
    rangePct > 0 ? Math.max(0, Math.round(total * (1 - rangePct / 100))) : total;
  const maxTotal =
    rangePct > 0 ? Math.max(0, Math.round(total * (1 + rangePct / 100))) : total;

  return {
    enabled: true,
    currency,
    total,
    minTotal,
    maxTotal,
    breakdown,
  };
}

export function formatQuoteEstimateText(quote: QuoteCalculationResult): string {
  if (!quote.enabled || quote.total <= 0) return "";
  if (quote.minTotal < quote.maxTotal) {
    return `${formatCurrencyAmount(quote.minTotal, quote.currency)} – ${formatCurrencyAmount(quote.maxTotal, quote.currency)}`;
  }
  return formatCurrencyAmount(quote.total, quote.currency);
}

const VALID_FIELD_TYPES = new Set<CrmFormFieldType>([
  "text",
  "phone",
  "email",
  "textarea",
  "select",
  "radio",
  "number",
  "slider",
]);

const VALID_MAP_TO = new Set<CrmFormFieldMapTo>([
  "name",
  "phone",
  "email",
  "company",
  "notes",
  "none",
]);

const VALID_PRICING_MODES = new Set<CrmFormPricingMode>([
  "none",
  "fixed_option",
  "per_unit",
  "multiplier",
]);

export type CrmFormPatchPayload = {
  summary?: string;
  name?: string;
  slug?: string;
  title?: string;
  description?: string;
  submitButtonText?: string;
  afterSubmitAction?: "message" | "redirect" | "whatsapp";
  successMessage?: string;
  redirectUrl?: string;
  whatsappNumber?: string;
  whatsappMessageTemplate?: string;
  tags?: string[];
  design?: CrmFormDesignSpec;
  fields?: CrmFormFieldSpec[];
  addFields?: CrmFormFieldSpec[];
  removeFieldIds?: string[];
};

function sanitizeFieldArray(rawList: unknown): CrmFormFieldSpec[] {
  if (!Array.isArray(rawList)) return [];
  const seenIds = new Set<string>();
  const fields: CrmFormFieldSpec[] = [];
  for (let i = 0; i < rawList.length && fields.length < 30; i += 1) {
    const f = rawList[i];
    if (!f || typeof f !== "object") continue;
    const obj = f as Record<string, unknown>;
    const label = strOrUndef(obj.label, 120);
    if (!label) continue;
    const rawId =
      strOrUndef(obj.id, 60) ?? label.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const baseId = rawId.replace(/^_+|_+$/g, "") || `field_${i + 1}`;
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${baseId.slice(0, 50)}_${suffix}`;
      suffix += 1;
    }
    seenIds.add(id);

    const type: CrmFormFieldType = VALID_FIELD_TYPES.has(
      obj.type as CrmFormFieldType,
    )
      ? (obj.type as CrmFormFieldType)
      : "text";
    const mapTo: CrmFormFieldMapTo | undefined = VALID_MAP_TO.has(
      obj.mapTo as CrmFormFieldMapTo,
    )
      ? (obj.mapTo as CrmFormFieldMapTo)
      : undefined;
    const pricingMode: CrmFormPricingMode | undefined =
      VALID_PRICING_MODES.has(obj.pricingMode as CrmFormPricingMode)
        ? (obj.pricingMode as CrmFormPricingMode)
        : undefined;

    const options = Array.isArray(obj.options)
      ? obj.options
          .filter((o): o is string => typeof o === "string")
          .map((o) => o.trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 50)
      : undefined;

    const optionPricesRaw =
      obj.optionPrices && typeof obj.optionPrices === "object"
        ? Object.fromEntries(
            Object.entries(obj.optionPrices as Record<string, unknown>)
              .map(([k, v]) => [k.trim().slice(0, 120), v] as const)
              .filter(
                (entry): entry is readonly [string, number] =>
                  entry[0].length > 0 &&
                  typeof entry[1] === "number" &&
                  Number.isFinite(entry[1]) &&
                  entry[1] >= 0,
              ),
          )
        : undefined;

    const resolvedType =
      (type === "select" || type === "radio") && (!options || options.length === 0)
        ? "text"
        : type;

    fields.push({
      id,
      label,
      type: resolvedType,
      required: Boolean(obj.required),
      ...(strOrUndef(obj.placeholder, 160)
        ? { placeholder: strOrUndef(obj.placeholder, 160) }
        : {}),
      ...(options && options.length > 0 ? { options } : {}),
      ...(mapTo ? { mapTo } : {}),
      ...(strOrUndef(obj.helpText, 240)
        ? { helpText: strOrUndef(obj.helpText, 240) }
        : {}),
      ...(typeof obj.defaultValue === "string" ||
      typeof obj.defaultValue === "number"
        ? { defaultValue: obj.defaultValue }
        : {}),
      ...(numOrUndef(obj.min, -1_000_000, 1_000_000_000) !== undefined
        ? { min: numOrUndef(obj.min, -1_000_000, 1_000_000_000) }
        : {}),
      ...(numOrUndef(obj.max, -1_000_000, 1_000_000_000) !== undefined
        ? { max: numOrUndef(obj.max, -1_000_000, 1_000_000_000) }
        : {}),
      ...(numOrUndef(obj.step, 0.01, 1_000_000) !== undefined
        ? { step: numOrUndef(obj.step, 0.01, 1_000_000) }
        : {}),
      ...(strOrUndef(obj.unitLabel, 24)
        ? { unitLabel: strOrUndef(obj.unitLabel, 24) }
        : {}),
      ...(pricingMode ? { pricingMode } : {}),
      ...(numOrUndef(obj.unitPrice) !== undefined
        ? { unitPrice: numOrUndef(obj.unitPrice) }
        : {}),
      ...(optionPricesRaw && Object.keys(optionPricesRaw).length > 0
        ? { optionPrices: optionPricesRaw }
        : {}),
    });
  }
  return fields;
}

function strOrUndef(val: unknown, max: number): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim().slice(0, max);
  return trimmed || undefined;
}

function numOrUndef(
  val: unknown,
  min = 0,
  max = 1_000_000_000,
): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.min(max, Math.max(min, val));
}

export function sanitizeDesignCrmFormArgs(
  raw: Record<string, unknown>,
): CrmFormPatchPayload | null {
  const patch: CrmFormPatchPayload = {};
  const summary = strOrUndef(raw.summary, 240);
  const name = strOrUndef(raw.name, 120);
  const slug = strOrUndef(raw.slug, 80)
    ?.toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  const title = strOrUndef(raw.title, 160);
  const description = strOrUndef(raw.description, 500);
  const submitButtonText = strOrUndef(raw.submitButtonText, 60);
  const successMessage = strOrUndef(raw.successMessage, 500);
  const redirectUrl = strOrUndef(raw.redirectUrl, 2048);
  const whatsappNumber = strOrUndef(raw.whatsappNumber, 30);
  const whatsappMessageTemplate = strOrUndef(raw.whatsappMessageTemplate, 1000);

  if (summary) patch.summary = summary;
  if (name) patch.name = name;
  if (slug && slug.length >= 2) patch.slug = slug;
  if (title) patch.title = title;
  if (description !== undefined) patch.description = description;
  if (submitButtonText) patch.submitButtonText = submitButtonText;
  if (
    raw.afterSubmitAction === "message" ||
    raw.afterSubmitAction === "redirect" ||
    raw.afterSubmitAction === "whatsapp"
  ) {
    patch.afterSubmitAction = raw.afterSubmitAction;
  }
  if (successMessage) patch.successMessage = successMessage;
  if (redirectUrl) patch.redirectUrl = redirectUrl;
  if (whatsappNumber) patch.whatsappNumber = whatsappNumber;
  if (whatsappMessageTemplate) {
    patch.whatsappMessageTemplate = whatsappMessageTemplate;
  }

  if (Array.isArray(raw.tags)) {
    const tags = raw.tags
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    if (tags.length > 0) patch.tags = tags;
  }

  if (raw.design && typeof raw.design === "object") {
    const d = raw.design as Record<string, unknown>;
    const design: CrmFormDesignSpec = {};
    if (d.mode === "form" || d.mode === "quote_calculator") design.mode = d.mode;
    if (
      d.layout === "centered" ||
      d.layout === "split_hero" ||
      d.layout === "compact"
    ) {
      design.layout = d.layout;
    }
    const accent = strOrUndef(d.accentColor, 16);
    if (accent) design.accentColor = normalizeHexColor(accent);
    if (
      d.surfaceTone === "light" ||
      d.surfaceTone === "dark" ||
      d.surfaceTone === "warm"
    ) {
      design.surfaceTone = d.surfaceTone;
    }
    const badgeText = strOrUndef(d.badgeText, 48);
    if (badgeText) design.badgeText = badgeText;
    const heroHighlight = strOrUndef(d.heroHighlight, 280);
    if (heroHighlight) design.heroHighlight = heroHighlight;
    const currency = strOrUndef(d.currency, 8);
    if (currency) design.currency = currency.toUpperCase();
    const basePrice = numOrUndef(d.basePrice);
    if (basePrice !== undefined) design.basePrice = basePrice;
    const estimateLabel = strOrUndef(d.estimateLabel, 80);
    if (estimateLabel) design.estimateLabel = estimateLabel;
    const estimateRangePercent = numOrUndef(d.estimateRangePercent, 0, 50);
    if (estimateRangePercent !== undefined) {
      design.estimateRangePercent = Math.round(estimateRangePercent);
    }
    if (typeof d.showBreakdown === "boolean") design.showBreakdown = d.showBreakdown;
    const designNotes = strOrUndef(d.designNotes, 500);
    if (designNotes) design.designNotes = designNotes;
    if (Object.keys(design).length > 0) patch.design = design;
  }

  const parsedFields = sanitizeFieldArray(raw.fields);
  if (parsedFields.length > 0) patch.fields = parsedFields;

  const parsedAddFields = sanitizeFieldArray(raw.addFields);
  if (parsedAddFields.length > 0) patch.addFields = parsedAddFields;

  if (Array.isArray(raw.removeFieldIds)) {
    const ids = raw.removeFieldIds
      .filter((x): x is string => typeof x === "string")
      .map((s) => s.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 30);
    if (ids.length > 0) patch.removeFieldIds = ids;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}
