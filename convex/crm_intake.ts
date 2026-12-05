import { ConvexError, v } from "convex/values";
import { internalAction, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireEditorRole, requireMember } from "./lib/auth";
import { assertNotSuspended } from "./lib/billing";
import { cleanText } from "./lib/validation";
import {
  calculateFormQuote,
  formatCurrencyAmount,
  formatQuoteEstimateText,
  normalizeHexColor,
} from "./lib/crm_form_calc";
import {
  crmFormAfterSubmitAction,
  crmFormDesignValidator,
  crmIntakeStatus,
  crmLeadFormFieldValidator,
  crmRotatorMode,
  crmRotatorOperatorValidator,
  crmRotatorWidgetDesignValidator,
} from "./schema/crm";

function assertSameWorkspace<T extends { workspaceId: Id<"workspaces"> }>(
  doc: T | null,
  expectedWorkspaceId: Id<"workspaces">,
  label: string,
): T {
  if (!doc) {
    throw new ConvexError({ code: "NOT_FOUND", message: `${label} not found` });
  }
  if (doc.workspaceId !== expectedWorkspaceId) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `${label} does not belong to this workspace`,
    });
  }
  return doc;
}

function cleanOptionalText(
  value: string | undefined,
  field: string,
  max: number,
): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return cleanText(trimmed, field, { min: 1, max });
}

function cleanSlug(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (normalized.length < 2) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Slug must contain at least 2 alphanumeric characters",
    });
  }
  if (normalized.length > 80) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Slug must be 80 characters or fewer",
    });
  }
  return normalized;
}

function normalizePhone(raw: string, field = "Phone number"): string {
  let digits = raw.replace(/\D/g, "").slice(0, 24);
  if (digits.startsWith("0") && digits.length >= 8) {
    digits = `62${digits.slice(1)}`.slice(0, 24);
  }
  if (digits.length < 6) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `${field} must contain at least 6 digits`,
    });
  }
  return digits;
}

function validateRedirectUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 2048) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Redirect URL must be 2048 characters or fewer",
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Redirect URL must be a valid http(s) URL",
    });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Redirect URL must use http:// or https://",
    });
  }
  return parsed.toString();
}

function cleanTags(tags: string[] | undefined): string[] | undefined {
  if (!tags) return undefined;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 20) break;
  }
  return result;
}

function buildWaUrl(phone: string, text?: string): string {
  const cleanPhone = phone.replace(/\D/g, "");
  const base = `https://wa.me/${cleanPhone}`;
  if (text && text.trim().length > 0) {
    return `${base}?text=${encodeURIComponent(text.trim())}`;
  }
  return base;
}

function applyRotatorTemplate(
  template: string | undefined,
  vars: {
    oname: string;
    companyNumber: string;
    utmSource: string;
    utmMedium: string;
    utmCampaign: string;
  },
): string | undefined {
  if (!template || !template.trim()) return undefined;
  return template
    .replace(/\[oname\]/gi, vars.oname)
    .replace(/\[company_number\]/gi, vars.companyNumber)
    .replace(/\[onumber\]/gi, vars.companyNumber)
    .replace(/\[utm_source\]/gi, vars.utmSource)
    .replace(/\[utm_medium\]/gi, vars.utmMedium)
    .replace(/\[utm_campaign\]/gi, vars.utmCampaign)
    .trim();
}

const VALID_EMBED_STYLES = new Set(["floating_bubble", "inline_card"] as const);
const VALID_WIDGET_POSITIONS = new Set(["bottom_right", "bottom_left"] as const);
const VALID_AVATAR_TYPES = new Set(["preset", "upload"] as const);
const VALID_AVATAR_PRESETS = new Set(["concierge", "whatsapp", "headset", "sparkles"] as const);
const VALID_SURFACE_TONES = new Set(["light", "dark", "warm"] as const);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeRotatorWidgetDesign(raw: unknown):
  | {
      embedStyle?: "floating_bubble" | "inline_card";
      position?: "bottom_right" | "bottom_left";
      avatarType?: "preset" | "upload";
      avatarPreset?: "concierge" | "whatsapp" | "headset" | "sparkles";
      avatarStorageId?: Id<"_storage">;
      brandName?: string;
      greetingTitle?: string;
      greetingMessage?: string;
      ctaLabel?: string;
      accentColor?: string;
      surfaceTone?: "light" | "dark" | "warm";
      showOnlineDot?: boolean;
      showOperatorAvatars?: boolean;
      designNotes?: string;
      useCustomCode?: boolean;
      customBubbleHtml?: string;
      customHtml?: string;
      customCss?: string;
    }
  | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const input = raw as Record<string, unknown>;

  let accentColor: string | undefined;
  if (typeof input.accentColor === "string") {
    const trimmed = input.accentColor.trim();
    if (trimmed.length > 0) {
      if (!HEX_COLOR_RE.test(trimmed)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Accent color must be a valid 6-digit hex color (e.g. #10b981)",
        });
      }
      accentColor = trimmed;
    }
  }

  const brandName =
    typeof input.brandName === "string"
      ? cleanOptionalText(input.brandName, "Brand name", 80)
      : undefined;
  const greetingTitle =
    typeof input.greetingTitle === "string"
      ? cleanOptionalText(input.greetingTitle, "Greeting title", 100)
      : undefined;
  const greetingMessage =
    typeof input.greetingMessage === "string"
      ? cleanOptionalText(input.greetingMessage, "Greeting message", 300)
      : undefined;
  const ctaLabel =
    typeof input.ctaLabel === "string"
      ? cleanOptionalText(input.ctaLabel, "CTA label", 40)
      : undefined;
  const designNotes =
    typeof input.designNotes === "string"
      ? cleanOptionalText(input.designNotes, "Design notes", 300)
      : undefined;

  const embedStyle =
    typeof input.embedStyle === "string" &&
    VALID_EMBED_STYLES.has(input.embedStyle as "floating_bubble" | "inline_card")
      ? (input.embedStyle as "floating_bubble" | "inline_card")
      : undefined;
  const position =
    typeof input.position === "string" &&
    VALID_WIDGET_POSITIONS.has(input.position as "bottom_right" | "bottom_left")
      ? (input.position as "bottom_right" | "bottom_left")
      : undefined;
  const avatarType =
    typeof input.avatarType === "string" &&
    VALID_AVATAR_TYPES.has(input.avatarType as "preset" | "upload")
      ? (input.avatarType as "preset" | "upload")
      : undefined;
  const avatarPreset =
    typeof input.avatarPreset === "string" &&
    VALID_AVATAR_PRESETS.has(
      input.avatarPreset as "concierge" | "whatsapp" | "headset" | "sparkles",
    )
      ? (input.avatarPreset as "concierge" | "whatsapp" | "headset" | "sparkles")
      : undefined;
  const surfaceTone =
    typeof input.surfaceTone === "string" &&
    VALID_SURFACE_TONES.has(input.surfaceTone as "light" | "dark" | "warm")
      ? (input.surfaceTone as "light" | "dark" | "warm")
      : undefined;

  const avatarStorageId =
    typeof input.avatarStorageId === "string" && input.avatarStorageId.trim().length > 0
      ? (input.avatarStorageId.trim() as Id<"_storage">)
      : undefined;

  const showOnlineDot =
    typeof input.showOnlineDot === "boolean" ? input.showOnlineDot : undefined;
  const showOperatorAvatars =
    typeof input.showOperatorAvatars === "boolean" ? input.showOperatorAvatars : undefined;
  const useCustomCode =
    typeof input.useCustomCode === "boolean" ? input.useCustomCode : undefined;
  const customBubbleHtml =
    typeof input.customBubbleHtml === "string"
      ? input.customBubbleHtml.trim().slice(0, 8000) || undefined
      : undefined;
  const customHtml =
    typeof input.customHtml === "string"
      ? input.customHtml.trim().slice(0, 12000) || undefined
      : undefined;
  const customCss =
    typeof input.customCss === "string"
      ? input.customCss.trim().slice(0, 8000) || undefined
      : undefined;

  const result = {
    ...(embedStyle !== undefined ? { embedStyle } : {}),
    ...(position !== undefined ? { position } : {}),
    ...(avatarType !== undefined ? { avatarType } : {}),
    ...(avatarPreset !== undefined ? { avatarPreset } : {}),
    ...(avatarStorageId !== undefined ? { avatarStorageId } : {}),
    ...(brandName !== undefined ? { brandName } : {}),
    ...(greetingTitle !== undefined ? { greetingTitle } : {}),
    ...(greetingMessage !== undefined ? { greetingMessage } : {}),
    ...(ctaLabel !== undefined ? { ctaLabel } : {}),
    ...(accentColor !== undefined ? { accentColor } : {}),
    ...(surfaceTone !== undefined ? { surfaceTone } : {}),
    ...(showOnlineDot !== undefined ? { showOnlineDot } : {}),
    ...(showOperatorAvatars !== undefined ? { showOperatorAvatars } : {}),
    ...(designNotes !== undefined ? { designNotes } : {}),
    ...(useCustomCode !== undefined ? { useCustomCode } : {}),
    ...(customBubbleHtml !== undefined ? { customBubbleHtml } : {}),
    ...(customHtml !== undefined ? { customHtml } : {}),
    ...(customCss !== undefined ? { customCss } : {}),
  };

  return Object.keys(result).length > 0 ? result : undefined;
}

// ---------------------------------------------------------------------------
// Workspace-Authenticated Endpoints: WhatsApp Rotator Links
// ---------------------------------------------------------------------------

export const generateRotatorAvatarUploadUrl = mutation({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const listRotatorLinks = query({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const links = await ctx.db
      .query("crmRotatorLinks")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(100);

    return await Promise.all(
      links.map(async (link) => {
        const widgetAvatarUrl = link.widgetDesign?.avatarStorageId
          ? await ctx.storage.getUrl(link.widgetDesign.avatarStorageId)
          : null;
        const operators = await Promise.all(
          link.operators.map(async (op) => ({
            ...op,
            avatarUrl: op.avatarStorageId
              ? await ctx.storage.getUrl(op.avatarStorageId)
              : null,
          })),
        );
        return {
          ...link,
          widgetAvatarUrl,
          operators,
        };
      }),
    );
  },
});

export const upsertRotatorLink = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    rotatorId: v.optional(v.id("crmRotatorLinks")),
    name: v.string(),
    slug: v.string(),
    mode: crmRotatorMode,
    status: crmIntakeStatus,
    companyChannelId: v.optional(v.id("whatsappChannels")),
    companyPhone: v.optional(v.string()),
    operators: v.array(crmRotatorOperatorValidator),
    messageTemplate: v.optional(v.string()),
    widgetDesign: v.optional(crmRotatorWidgetDesignValidator),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const name = cleanText(args.name, "Rotator name", { min: 1, max: 120 });
    const slug = cleanSlug(args.slug);
    const messageTemplate = cleanOptionalText(
      args.messageTemplate,
      "Message template",
      1000,
    );
    const widgetDesign = sanitizeRotatorWidgetDesign(args.widgetDesign);

    if (args.companyChannelId) {
      assertSameWorkspace(
        await ctx.db.get("whatsappChannels", args.companyChannelId),
        args.workspaceId,
        "WhatsApp channel",
      );
    }
    const companyPhone =
      args.companyPhone !== undefined && args.companyPhone.trim().length > 0
        ? normalizePhone(args.companyPhone, "Company WhatsApp number")
        : undefined;

    if (args.operators.length === 0) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "At least one operator is required",
      });
    }
    if (args.operators.length > 50) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "A rotator can have at most 50 operators",
      });
    }

    const operators = await Promise.all(
      args.operators.map(async (op, index) => {
        if (op.userId) {
          const membership = await ctx.db
            .query("workspaceMembers")
            .withIndex("by_workspace_and_user", (q) =>
              q.eq("workspaceId", args.workspaceId).eq("userId", op.userId!),
            )
            .unique();
          if (!membership) {
            throw new ConvexError({
              code: "FORBIDDEN",
              message: `Operator ${index + 1} does not belong to this workspace`,
            });
          }
        }
        return {
          id: cleanOptionalText(op.id, "Operator ID", 60) ?? `op_${index + 1}`,
          ...(op.userId ? { userId: op.userId } : {}),
          name: cleanText(op.name, `Operator ${index + 1} name`, {
            min: 1,
            max: 80,
          }),
          phone: normalizePhone(
            op.phone,
            `Operator ${index + 1} notification phone`,
          ),
          active: op.active ?? true,
          weight: op.weight,
          ...(op.avatarStorageId ? { avatarStorageId: op.avatarStorageId } : {}),
          ...(cleanOptionalText(op.roleLabel, "Operator role label", 60)
            ? { roleLabel: cleanOptionalText(op.roleLabel, "Operator role label", 60) }
            : {}),
        };
      }),
    );

    const existingWithSlug = await ctx.db
      .query("crmRotatorLinks")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existingWithSlug && existingWithSlug._id !== args.rotatorId) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "This rotator slug is already in use",
      });
    }

    const nowIso = new Date().toISOString();

    if (args.rotatorId) {
      const existing = assertSameWorkspace(
        await ctx.db.get("crmRotatorLinks", args.rotatorId),
        args.workspaceId,
        "Rotator link",
      );
      await ctx.db.patch("crmRotatorLinks", existing._id, {
        name,
        slug,
        mode: args.mode,
        status: args.status,
        companyChannelId: args.companyChannelId,
        companyPhone,
        operators,
        messageTemplate,
        ...(args.widgetDesign !== undefined ? { widgetDesign } : {}),
        updatedAt: nowIso,
      });
      return existing._id;
    }

    return await ctx.db.insert("crmRotatorLinks", {
      workspaceId: args.workspaceId,
      name,
      slug,
      mode: args.mode,
      status: args.status,
      companyChannelId: args.companyChannelId,
      companyPhone,
      operators,
      messageTemplate,
      ...(widgetDesign !== undefined ? { widgetDesign } : {}),
      nextOperatorIndex: 0,
      clicks: 0,
      createdBy: user._id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const deleteRotatorLink = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    rotatorId: v.id("crmRotatorLinks"),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const existing = assertSameWorkspace(
      await ctx.db.get("crmRotatorLinks", args.rotatorId),
      args.workspaceId,
      "Rotator link",
    );
    await ctx.db.delete("crmRotatorLinks", existing._id);
  },
});

// ---------------------------------------------------------------------------
// Workspace-Authenticated Endpoints: Embeddable Lead Forms
// ---------------------------------------------------------------------------

export const listLeadForms = query({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("crmLeadForms")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(100);
  },
});

export const upsertLeadForm = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    formId: v.optional(v.id("crmLeadForms")),
    name: v.string(),
    slug: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    status: crmIntakeStatus,
    pipelineId: v.id("crmPipelines"),
    stageId: v.string(),
    fields: v.array(crmLeadFormFieldValidator),
    design: v.optional(crmFormDesignValidator),
    submitButtonText: v.optional(v.string()),
    afterSubmitAction: crmFormAfterSubmitAction,
    successMessage: v.optional(v.string()),
    redirectUrl: v.optional(v.string()),
    whatsappNumber: v.optional(v.string()),
    whatsappMessageTemplate: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const name = cleanText(args.name, "Form name", { min: 1, max: 120 });
    const slug = cleanSlug(args.slug);
    const title = cleanOptionalText(args.title, "Form title", 160);
    const description = cleanOptionalText(
      args.description,
      "Form description",
      500,
    );
    const submitButtonText = cleanOptionalText(
      args.submitButtonText,
      "Submit button text",
      60,
    );
    const successMessage = cleanOptionalText(
      args.successMessage,
      "Success message",
      500,
    );
    const redirectUrl = validateRedirectUrl(args.redirectUrl);
    const whatsappMessageTemplate = cleanOptionalText(
      args.whatsappMessageTemplate,
      "WhatsApp message template",
      1000,
    );
    const whatsappNumber = args.whatsappNumber?.trim()
      ? normalizePhone(args.whatsappNumber, "WhatsApp number")
      : undefined;

    if (args.afterSubmitAction === "redirect" && !redirectUrl) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Redirect URL is required when after-submit action is redirect",
      });
    }
    if (args.afterSubmitAction === "whatsapp" && !whatsappNumber) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message:
          "WhatsApp number is required when after-submit action is whatsapp",
      });
    }

    const pipeline = assertSameWorkspace(
      await ctx.db.get("crmPipelines", args.pipelineId),
      args.workspaceId,
      "Pipeline",
    );
    if (!pipeline.stages.some((s) => s.id === args.stageId)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Selected stage does not exist in the target pipeline",
      });
    }

    if (args.fields.length === 0) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "At least one form field is required",
      });
    }
    if (args.fields.length > 30) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "A lead form can have at most 30 fields",
      });
    }

    const seenFieldIds = new Set<string>();
    const fields = args.fields.map((f, index) => {
      const id = cleanText(f.id, `Field ${index + 1} ID`, { min: 1, max: 60 });
      if (seenFieldIds.has(id)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `Duplicate field ID: ${id}`,
        });
      }
      seenFieldIds.add(id);

      const options = f.options
        ?.map((opt) => opt.trim().slice(0, 120))
        .filter((opt) => opt.length > 0)
        .slice(0, 50);

      if ((f.type === "select" || f.type === "radio") && (!options || options.length === 0)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `${f.type === "radio" ? "Choice" : "Select"} field "${f.label}" requires at least one option`,
        });
      }

      const cleanedOptionPrices: Record<string, number> | undefined = f.optionPrices
        ? Object.fromEntries(
            Object.entries(f.optionPrices)
              .map(([k, val]) => [k.trim().slice(0, 120), val] as const)
              .filter(
                ([k, val]) =>
                  k.length > 0 && typeof val === "number" && Number.isFinite(val) && val >= 0 && val <= 1_000_000_000,
              )
              .slice(0, 50),
          )
        : undefined;

      const min = typeof f.min === "number" && Number.isFinite(f.min) ? f.min : undefined;
      const max = typeof f.max === "number" && Number.isFinite(f.max) ? f.max : undefined;
      const step =
        typeof f.step === "number" && Number.isFinite(f.step) && f.step > 0 ? f.step : undefined;
      const unitPrice =
        typeof f.unitPrice === "number" && Number.isFinite(f.unitPrice) && f.unitPrice >= 0
          ? Math.min(f.unitPrice, 1_000_000_000)
          : undefined;
      const helpText = cleanOptionalText(f.helpText, "Help text", 240);
      const unitLabel = cleanOptionalText(f.unitLabel, "Unit label", 24);

      return {
        id,
        label: cleanText(f.label, `Field ${index + 1} label`, {
          min: 1,
          max: 120,
        }),
        type: f.type,
        required: f.required,
        placeholder: cleanOptionalText(f.placeholder, "Placeholder", 160),
        options,
        mapTo: f.mapTo,
        ...(helpText ? { helpText } : {}),
        ...(f.defaultValue !== undefined ? { defaultValue: f.defaultValue } : {}),
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(step !== undefined ? { step } : {}),
        ...(unitLabel ? { unitLabel } : {}),
        ...(f.pricingMode ? { pricingMode: f.pricingMode } : {}),
        ...(unitPrice !== undefined ? { unitPrice } : {}),
        ...(cleanedOptionPrices && Object.keys(cleanedOptionPrices).length > 0
          ? { optionPrices: cleanedOptionPrices }
          : {}),
      };
    });

    const cleanedDesign = args.design
      ? {
          ...(args.design.mode ? { mode: args.design.mode } : {}),
          ...(args.design.layout ? { layout: args.design.layout } : {}),
          ...(args.design.accentColor
            ? { accentColor: normalizeHexColor(args.design.accentColor) }
            : {}),
          ...(args.design.surfaceTone ? { surfaceTone: args.design.surfaceTone } : {}),
          ...(cleanOptionalText(args.design.badgeText, "Badge text", 48)
            ? { badgeText: cleanOptionalText(args.design.badgeText, "Badge text", 48) }
            : {}),
          ...(cleanOptionalText(args.design.heroHighlight, "Hero highlight", 280)
            ? {
                heroHighlight: cleanOptionalText(
                  args.design.heroHighlight,
                  "Hero highlight",
                  280,
                ),
              }
            : {}),
          ...(args.design.currency?.trim()
            ? { currency: args.design.currency.trim().toUpperCase().slice(0, 8) }
            : {}),
          ...(typeof args.design.basePrice === "number" &&
          Number.isFinite(args.design.basePrice) &&
          args.design.basePrice >= 0
            ? { basePrice: Math.min(args.design.basePrice, 1_000_000_000) }
            : {}),
          ...(cleanOptionalText(args.design.estimateLabel, "Estimate label", 80)
            ? {
                estimateLabel: cleanOptionalText(
                  args.design.estimateLabel,
                  "Estimate label",
                  80,
                ),
              }
            : {}),
          ...(typeof args.design.estimateRangePercent === "number" &&
          Number.isFinite(args.design.estimateRangePercent)
            ? {
                estimateRangePercent: Math.min(
                  50,
                  Math.max(0, Math.round(args.design.estimateRangePercent)),
                ),
              }
            : {}),
          ...(args.design.showBreakdown !== undefined
            ? { showBreakdown: args.design.showBreakdown }
            : {}),
          ...(cleanOptionalText(args.design.designNotes, "Design notes", 500)
            ? {
                designNotes: cleanOptionalText(
                  args.design.designNotes,
                  "Design notes",
                  500,
                ),
              }
            : {}),
        }
      : undefined;

    const existingWithSlug = await ctx.db
      .query("crmLeadForms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existingWithSlug && existingWithSlug._id !== args.formId) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "This form slug is already in use",
      });
    }

    const nowIso = new Date().toISOString();
    const tags = cleanTags(args.tags);

    if (args.formId) {
      const existing = assertSameWorkspace(
        await ctx.db.get("crmLeadForms", args.formId),
        args.workspaceId,
        "Lead form",
      );
      await ctx.db.patch("crmLeadForms", existing._id, {
        name,
        slug,
        title,
        description,
        status: args.status,
        pipelineId: args.pipelineId,
        stageId: args.stageId,
        fields,
        design: cleanedDesign,
        submitButtonText,
        afterSubmitAction: args.afterSubmitAction,
        successMessage,
        redirectUrl,
        whatsappNumber,
        whatsappMessageTemplate,
        tags,
        updatedAt: nowIso,
      });
      return existing._id;
    }

    return await ctx.db.insert("crmLeadForms", {
      workspaceId: args.workspaceId,
      name,
      slug,
      title,
      description,
      status: args.status,
      pipelineId: args.pipelineId,
      stageId: args.stageId,
      fields,
      ...(cleanedDesign ? { design: cleanedDesign } : {}),
      submitButtonText,
      afterSubmitAction: args.afterSubmitAction,
      successMessage,
      redirectUrl,
      whatsappNumber,
      whatsappMessageTemplate,
      tags,
      submissionsCount: 0,
      createdBy: user._id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const deleteLeadForm = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    formId: v.id("crmLeadForms"),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const existing = assertSameWorkspace(
      await ctx.db.get("crmLeadForms", args.formId),
      args.workspaceId,
      "Lead form",
    );
    await ctx.db.delete("crmLeadForms", existing._id);
  },
});

// ---------------------------------------------------------------------------
// Public (Unauthenticated) Endpoints
// ---------------------------------------------------------------------------

export const getPublicRotatorLink = query({
  args: {
    slug: v.string(),
  },
  handler: async (ctx, args) => {
    const slug = cleanSlug(args.slug);
    const rotator = await ctx.db
      .query("crmRotatorLinks")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!rotator) return null;

    let widgetDesign:
      | (Omit<NonNullable<typeof rotator.widgetDesign>, "avatarStorageId"> & {
          avatarUrl: string | null;
        })
      | undefined;
    if (rotator.widgetDesign) {
      const { avatarStorageId, ...rest } = rotator.widgetDesign;
      const avatarUrl = avatarStorageId
        ? await ctx.storage.getUrl(avatarStorageId)
        : null;
      widgetDesign = {
        ...rest,
        avatarUrl,
      };
    }

    const operators =
      rotator.widgetDesign?.showOperatorAvatars === false
        ? []
        : await Promise.all(
            rotator.operators
              .filter((op) => op.active !== false)
              .map(async (op, index) => ({
                id: op.id ?? `op_${index + 1}`,
                name: op.name,
                roleLabel: op.roleLabel,
                avatarUrl: op.avatarStorageId
                  ? await ctx.storage.getUrl(op.avatarStorageId)
                  : null,
              })),
          );

    return {
      name: rotator.name,
      slug: rotator.slug,
      status: rotator.status,
      mode: rotator.mode,
      widgetDesign,
      operators,
    };
  },
});

export const resolveRotatorClick = mutation({
  args: {
    slug: v.string(),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const slug = cleanSlug(args.slug);
    const rotator = await ctx.db
      .query("crmRotatorLinks")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();

    if (!rotator) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Rotator link not found",
      });
    }
    if (rotator.status !== "active") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This rotator link is currently paused",
      });
    }

    const activeOperators = rotator.operators.filter((op) => op.active !== false);
    if (activeOperators.length === 0) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This rotator link has no active operators",
      });
    }

    // Resolve the single Company / Sales WhatsApp destination number.
    // Operators' personal phones are reserved strictly for lead notifications.
    let destinationPhone = rotator.companyPhone;
    if (rotator.companyChannelId) {
      const selectedChannel = await ctx.db.get("whatsappChannels", rotator.companyChannelId);
      const channelDigits = selectedChannel?.phoneNumber?.replace(/\D/g, "") ?? "";
      if (channelDigits.length >= 6) {
        destinationPhone = channelDigits;
      }
    }
    if (!destinationPhone) {
      const channels = await ctx.db
        .query("whatsappChannels")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", rotator.workspaceId))
        .take(50);
      const workspacePrimary =
        channels.find(
          (c) =>
            (c.scope === "workspace" || !c.agentId) &&
            c.status === "connected" &&
            (c.phoneNumber?.replace(/\D/g, "").length ?? 0) >= 6,
        ) ??
        channels.find(
          (c) =>
            (c.scope === "workspace" || !c.agentId) &&
            (c.phoneNumber?.replace(/\D/g, "").length ?? 0) >= 6,
        ) ??
        channels.find((c) => (c.phoneNumber?.replace(/\D/g, "").length ?? 0) >= 6);
      const fallbackDigits = workspacePrimary?.phoneNumber?.replace(/\D/g, "") ?? "";
      if (fallbackDigits.length >= 6) {
        destinationPhone = fallbackDigits;
      }
    }
    if (!destinationPhone || destinationPhone.replace(/\D/g, "").length < 6) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message:
          "No Company WhatsApp number is configured for this rotator link yet.",
      });
    }

    // Respect operator weight (1..20) in round_robin and random rotation pools.
    const weightedPool: typeof activeOperators = [];
    for (const op of activeOperators) {
      const copies =
        rotator.mode === "sequential"
          ? 1
          : Math.min(20, Math.max(1, Math.round(op.weight ?? 1)));
      for (let i = 0; i < copies; i += 1) {
        weightedPool.push(op);
      }
    }

    const selectedIndex =
      rotator.mode === "random"
        ? Math.floor(Math.random() * weightedPool.length)
        : rotator.nextOperatorIndex % weightedPool.length;

    const operator = weightedPool[selectedIndex]!;
    const utmSource =
      cleanOptionalText(args.utmSource, "utmSource", 120) ?? "";
    const utmMedium =
      cleanOptionalText(args.utmMedium, "utmMedium", 120) ?? "";
    const utmCampaign =
      cleanOptionalText(args.utmCampaign, "utmCampaign", 120) ?? "";

    const messageText = applyRotatorTemplate(rotator.messageTemplate, {
      oname: operator.name,
      companyNumber: destinationPhone,
      utmSource,
      utmMedium,
      utmCampaign,
    });

    const nowIso = new Date().toISOString();
    await ctx.db.insert("crmRotatorClicks", {
      workspaceId: rotator.workspaceId,
      rotatorId: rotator._id,
      ...(operator.id ? { operatorId: operator.id } : {}),
      operatorName: operator.name,
      operatorPhone: operator.phone,
      ...(operator.userId ? { operatorUserId: operator.userId } : {}),
      ...(utmSource ? { utmSource } : {}),
      ...(utmMedium ? { utmMedium } : {}),
      ...(utmCampaign ? { utmCampaign } : {}),
      createdAt: nowIso,
    });
    await ctx.db.patch("crmRotatorLinks", rotator._id, {
      clicks: rotator.clicks + 1,
      nextOperatorIndex: rotator.nextOperatorIndex + 1,
      updatedAt: nowIso,
    });

    return {
      waUrl: buildWaUrl(destinationPhone, messageText),
      operatorName: operator.name,
      phone: destinationPhone,
    };
  },
});

export const getPublicLeadForm = query({
  args: {
    slug: v.string(),
  },
  handler: async (ctx, args) => {
    const slug = cleanSlug(args.slug);
    const form = await ctx.db
      .query("crmLeadForms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!form) return null;

    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", form.workspaceId))
      .unique();

    return {
      name: form.name,
      slug: form.slug,
      title: form.title ?? form.name,
      description: form.description,
      status: form.status,
      fields: form.fields,
      design: form.design,
      submitButtonText: form.submitButtonText ?? "Submit",
      pixels: {
        metaPixelId: settings?.metaPixelId || undefined,
        ga4MeasurementId: settings?.ga4MeasurementId || undefined,
        tiktokPixelId: settings?.tiktokPixelId || undefined,
      },
    };
  },
});

export const submitPublicLeadForm = mutation({
  args: {
    slug: v.string(),
    values: v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean()),
    ),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const submittedKeys = Object.keys(args.values);
    if (submittedKeys.length > 40) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Too many form fields submitted",
      });
    }

    const slug = cleanSlug(args.slug);
    const form = await ctx.db
      .query("crmLeadForms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();

    if (!form) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Lead form not found",
      });
    }
    if (form.status !== "active") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This lead form is currently paused",
      });
    }

    const utmSource = cleanOptionalText(args.utmSource, "utmSource", 120);
    const utmMedium = cleanOptionalText(args.utmMedium, "utmMedium", 120);
    const utmCampaign = cleanOptionalText(args.utmCampaign, "utmCampaign", 120);

    let mappedName: string | undefined;
    let mappedPhone: string | undefined;
    let mappedEmail: string | undefined;
    let mappedCompany: string | undefined;
    const notesParts: string[] = [];
    const customFields: Record<string, string> = {};

    for (const field of form.fields) {
      const rawValue = args.values[field.id];
      const strValue = rawValue === undefined ? "" : String(rawValue);
      const maxLen = field.type === "file" ? 15000 : field.type === "textarea" ? 2000 : 500;

      const cleaned = field.required
        ? cleanText(strValue, field.label, { min: 1, max: maxLen })
        : cleanText(strValue, field.label, { min: 0, max: maxLen });

      if (!cleaned) continue;

      if (field.type === "url") {
        const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
        try {
          const parsed = new URL(candidate);
          if (!parsed.hostname.includes(".")) {
            throw new Error("Invalid host");
          }
        } catch {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: `${field.label} must be a valid website URL`,
          });
        }
      }

      if (
        (field.type === "select" || field.type === "radio") &&
        field.options &&
        field.options.length > 0 &&
        !field.options.includes(cleaned)
      ) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `Invalid option selected for ${field.label}`,
        });
      }

      if (field.type === "number" || field.type === "slider") {
        const numericVal = Number(cleaned);
        if (!Number.isFinite(numericVal)) {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: `${field.label} must be a valid number`,
          });
        }
        if (field.min !== undefined && numericVal < field.min) {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: `${field.label} must be at least ${field.min}`,
          });
        }
        if (field.max !== undefined && numericVal > field.max) {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: `${field.label} must be at most ${field.max}`,
          });
        }
      }

      if (
        field.type === "email" &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)
      ) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `${field.label} must be a valid email address`,
        });
      }

      switch (field.mapTo) {
        case "name":
          mappedName = cleaned.slice(0, 120);
          break;
        case "phone":
          mappedPhone = normalizePhone(cleaned, field.label);
          break;
        case "email":
          mappedEmail = cleaned.slice(0, 160);
          break;
        case "company":
          mappedCompany = cleaned.slice(0, 120);
          break;
        case "notes":
          notesParts.push(cleaned);
          break;
        default: {
          const displayVal =
            field.type === "file" && cleaned.includes("::")
              ? cleaned.split("::")[0] || cleaned
              : cleaned;
          notesParts.push(`${field.label}: ${displayVal}`);
          if (Object.keys(customFields).length < 20) {
            customFields[field.label.slice(0, 60)] = displayVal.slice(0, 300);
          }
          break;
        }
      }
    }

    const quote = calculateFormQuote(
      { fields: form.fields, design: form.design },
      args.values,
    );
    const estimateText = formatQuoteEstimateText(quote);
    if (quote.enabled && quote.total > 0) {
      notesParts.push(`Estimated Quote: ${estimateText}`);
      for (const line of quote.breakdown) {
        notesParts.push(
          `  - ${line.label}${line.detail ? ` (${line.detail})` : ""}: ${formatCurrencyAmount(line.amount, quote.currency)}`,
        );
      }
    }

    if (utmSource) notesParts.push(`UTM Source: ${utmSource}`);
    if (utmMedium) notesParts.push(`UTM Medium: ${utmMedium}`);
    if (utmCampaign) notesParts.push(`UTM Campaign: ${utmCampaign}`);
    const combinedNotes =
      notesParts.length > 0 ? notesParts.join("\n").slice(0, 4000) : undefined;

    const pipeline = await ctx.db.get("crmPipelines", form.pipelineId);
    if (!pipeline || pipeline.workspaceId !== form.workspaceId) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Target pipeline is unavailable",
      });
    }
    const resolvedStageId = pipeline.stages.some((s) => s.id === form.stageId)
      ? form.stageId
      : (pipeline.stages[0]?.id ?? form.stageId);

    const nowIso = new Date().toISOString();

    const existingContact = mappedPhone
      ? await ctx.db
          .query("crmContacts")
          .withIndex("by_workspace_and_phone", (q) =>
            q.eq("workspaceId", form.workspaceId).eq("phone", mappedPhone),
          )
          .first()
      : null;

    const dealFields =
      quote.enabled && quote.total > 0
        ? { dealValue: quote.total, currency: quote.currency }
        : {};

    if (existingContact) {
      const altNameNote =
        mappedName && existingContact.name && mappedName !== existingContact.name
          ? `Additional Submission Name: ${mappedName}`
          : undefined;
      const mergedNotes = [existingContact.notes, altNameNote, combinedNotes]
        .filter((part): part is string => Boolean(part && part.trim()))
        .join("\n\n")
        .slice(0, 4000);

      const mergedCustomFields =
        Object.keys(customFields).length > 0
          ? { ...(existingContact.customFields ?? {}), ...customFields }
          : existingContact.customFields;

      await ctx.db.patch("crmContacts", existingContact._id, {
        ...(!existingContact.name?.trim() && mappedName ? { name: mappedName } : {}),
        ...(mappedEmail ? { email: mappedEmail } : {}),
        ...(mappedCompany ? { company: mappedCompany } : {}),
        ...(mergedNotes ? { notes: mergedNotes } : {}),
        ...(mergedCustomFields ? { customFields: mergedCustomFields } : {}),
        ...(utmSource ? { utmSource } : {}),
        ...(utmMedium ? { utmMedium } : {}),
        ...(utmCampaign ? { utmCampaign } : {}),
        ...(!existingContact.sourceFormId
          ? { sourceFormId: form._id, sourceFormName: form.name }
          : {}),
        ...dealFields,
        pipelineId: form.pipelineId,
        stageId: resolvedStageId,
        updatedAt: nowIso,
      });
    } else {
      const newContactId = await ctx.db.insert("crmContacts", {
        workspaceId: form.workspaceId,
        name:
          mappedName || mappedEmail || mappedPhone || "Lead Form Submission",
        phone: mappedPhone,
        email: mappedEmail,
        company: mappedCompany,
        pipelineId: form.pipelineId,
        stageId: resolvedStageId,
        ...dealFields,
        tags: form.tags && form.tags.length > 0 ? form.tags : ["lead-form"],
        ...(Object.keys(customFields).length > 0 ? { customFields } : {}),
        ...(utmSource ? { utmSource } : {}),
        ...(utmMedium ? { utmMedium } : {}),
        ...(utmCampaign ? { utmCampaign } : {}),
        notes: combinedNotes,
        source: "form",
        sourceFormId: form._id,
        sourceFormName: form.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await ctx.scheduler.runAfter(0, internal.crm_automations.fireEventAutomations, {
        workspaceId: form.workspaceId,
        triggerType: "new_lead",
        contactId: newContactId,
      });
    }

    const crmSettings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", form.workspaceId))
      .unique();
    if (crmSettings?.webhookUrl && /^https?:\/\/.+/i.test(crmSettings.webhookUrl)) {
      await ctx.scheduler.runAfter(0, internal.crm_intake.dispatchLeadWebhook, {
        webhookUrl: crmSettings.webhookUrl,
        payload: {
          event: "lead.created",
          formSlug: form.slug,
          formName: form.name,
          name: mappedName ?? null,
          phone: mappedPhone ?? null,
          email: mappedEmail ?? null,
          company: mappedCompany ?? null,
          utmSource: utmSource ?? null,
          utmMedium: utmMedium ?? null,
          utmCampaign: utmCampaign ?? null,
          dealValue: quote.enabled && quote.total > 0 ? quote.total : null,
          customFields,
          submittedAt: nowIso,
        },
      });
    }

    await ctx.db.patch("crmLeadForms", form._id, {
      submissionsCount: form.submissionsCount + 1,
      updatedAt: nowIso,
    });

    const interpolatedWaMessage = form.whatsappMessageTemplate
      ?.replace(/\{\{\s*estimate\s*\}\}/gi, estimateText || "Pending estimate")
      .replace(/\{\{\s*name\s*\}\}/gi, mappedName || "there");

    const waUrl =
      form.afterSubmitAction === "whatsapp" && form.whatsappNumber
        ? buildWaUrl(form.whatsappNumber, interpolatedWaMessage)
        : undefined;

    return {
      afterSubmitAction: form.afterSubmitAction,
      successMessage:
        form.successMessage ?? "Thank you! Your information has been submitted.",
      redirectUrl:
        form.afterSubmitAction === "redirect" ? form.redirectUrl : undefined,
      waUrl,
      ...(quote.enabled && quote.total > 0
        ? { estimateText, dealValue: quote.total, currency: quote.currency }
        : {}),
    };
  },
});

export const dispatchLeadWebhook = internalAction({
  args: {
    webhookUrl: v.string(),
    payload: v.any(),
  },
  handler: async (_ctx, args) => {
    try {
      await fetch(args.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args.payload),
      });
    } catch (err) {
      console.warn("Lead webhook delivery failed:", err);
    }
    return null;
  },
});
