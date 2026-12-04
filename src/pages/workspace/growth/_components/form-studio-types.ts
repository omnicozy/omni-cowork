import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import {
  normalizeHexColor,
  type CrmFormDesignSpec,
  type CrmFormFieldMapTo,
  type CrmFormFieldSpec,
  type CrmFormFieldType,
  type CrmFormPatchPayload,
  type CrmFormPricingMode,
} from "@/convex/lib/crm_form_calc.ts";

export type IntakeStatus = "active" | "paused";
export type AfterSubmitAction = "message" | "redirect" | "whatsapp";

export type LeadFormDraftState = {
  formId?: Id<"crmLeadForms">;
  name: string;
  title: string;
  description: string;
  slug: string;
  status: IntakeStatus;
  pipelineId: string;
  stageId: string;
  fields: CrmFormFieldSpec[];
  design: CrmFormDesignSpec;
  submitButtonText: string;
  afterSubmitAction: AfterSubmitAction;
  successMessage: string;
  redirectUrl: string;
  whatsappNumber: string;
  whatsappMessageTemplate: string;
};

export function slugifyFormName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function createStarterDraft(
  kind: "form" | "quote_calculator",
  pipelines: Doc<"crmPipelines">[] | undefined,
): LeadFormDraftState {
  const defaultPipeline =
    pipelines?.find((p) => p.isDefault) ?? pipelines?.[0];
  const suffix = String(Date.now()).slice(-4);

  if (kind === "quote_calculator") {
    return {
      name: "Instant Project Quote",
      title: "Get an Instant Project Estimate",
      description:
        "Choose your package tier and project size below to see your estimated budget immediately.",
      slug: `project-quote-${suffix}`,
      status: "active",
      pipelineId: defaultPipeline?._id ?? "",
      stageId: defaultPipeline?.stages[0]?.id ?? "",
      design: {
        mode: "quote_calculator",
        layout: "split_hero",
        accentColor: "#10b981",
        surfaceTone: "light",
        badgeText: "Instant Quote",
        heroHighlight: "Transparent pricing calculated live as you customize.",
        currency: "IDR",
        basePrice: 1_500_000,
        estimateLabel: "Estimated Investment",
        estimateRangePercent: 10,
        showBreakdown: true,
      },
      fields: [
        {
          id: "package_tier",
          label: "Package Tier",
          type: "radio",
          required: true,
          options: ["Standard", "Premium", "Signature"],
          pricingMode: "fixed_option",
          optionPrices: {
            Standard: 2_500_000,
            Premium: 5_000_000,
            Signature: 9_500_000,
          },
          defaultValue: "Standard",
          mapTo: "notes",
        },
        {
          id: "area_sqm",
          label: "Estimated Area",
          type: "slider",
          required: true,
          min: 10,
          max: 120,
          step: 5,
          defaultValue: 25,
          unitLabel: "m²",
          pricingMode: "per_unit",
          unitPrice: 450_000,
          mapTo: "notes",
        },
        {
          id: "full_name",
          label: "Full Name",
          type: "text",
          required: true,
          placeholder: "Your full name",
          mapTo: "name",
        },
        {
          id: "phone",
          label: "WhatsApp / Phone",
          type: "phone",
          required: true,
          placeholder: "+62 812...",
          mapTo: "phone",
        },
      ],
      submitButtonText: "Request My Quote",
      afterSubmitAction: "message",
      successMessage:
        "Thank you! Our team received your quote request and will message you on WhatsApp shortly.",
      redirectUrl: "",
      whatsappNumber: "",
      whatsappMessageTemplate:
        "Hi! My name is {{name}} and I just generated an estimate ({{estimate}}).",
    };
  }

  return {
    name: "New Lead Form",
    title: "Request Information",
    description:
      "Leave your details below and our team will reach out right away.",
    slug: `lead-form-${suffix}`,
    status: "active",
    pipelineId: defaultPipeline?._id ?? "",
    stageId: defaultPipeline?.stages[0]?.id ?? "",
    design: {
      mode: "form",
      layout: "centered",
      accentColor: "#10b981",
      surfaceTone: "light",
      currency: "IDR",
    },
    fields: [
      {
        id: "full_name",
        label: "Full Name",
        type: "text",
        required: true,
        placeholder: "Your full name",
        mapTo: "name",
      },
      {
        id: "phone",
        label: "WhatsApp / Phone",
        type: "phone",
        required: true,
        placeholder: "+62 812...",
        mapTo: "phone",
      },
      {
        id: "notes",
        label: "How can we help?",
        type: "textarea",
        required: false,
        placeholder: "Tell us briefly what you need...",
        mapTo: "notes",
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

export function docToDraft(
  form: Doc<"crmLeadForms">,
  pipelines: Doc<"crmPipelines">[] | undefined,
): LeadFormDraftState {
  const defaultPipeline =
    pipelines?.find((p) => p._id === form.pipelineId) ??
    pipelines?.find((p) => p.isDefault) ??
    pipelines?.[0];

  return {
    formId: form._id,
    name: form.name,
    title: form.title ?? form.name,
    description: form.description ?? "",
    slug: form.slug,
    status: form.status,
    pipelineId: form.pipelineId || defaultPipeline?._id || "",
    stageId: form.stageId || defaultPipeline?.stages[0]?.id || "",
    fields: form.fields.map((f) => ({
      id: f.id,
      label: f.label,
      type: f.type as CrmFormFieldType,
      required: f.required,
      placeholder: f.placeholder,
      options: f.options,
      mapTo: (f.mapTo as CrmFormFieldMapTo | undefined) ?? "none",
      helpText: f.helpText,
      defaultValue: f.defaultValue,
      min: f.min,
      max: f.max,
      step: f.step,
      unitLabel: f.unitLabel,
      pricingMode: f.pricingMode as CrmFormPricingMode | undefined,
      unitPrice: f.unitPrice,
      optionPrices: f.optionPrices,
    })),
    design: {
      mode: form.design?.mode ?? "form",
      layout: form.design?.layout ?? "centered",
      accentColor: normalizeHexColor(form.design?.accentColor, "#10b981"),
      surfaceTone: form.design?.surfaceTone ?? "light",
      badgeText: form.design?.badgeText,
      heroHighlight: form.design?.heroHighlight,
      currency: form.design?.currency ?? "IDR",
      basePrice: form.design?.basePrice,
      estimateLabel: form.design?.estimateLabel,
      estimateRangePercent: form.design?.estimateRangePercent,
      showBreakdown: form.design?.showBreakdown ?? true,
      designNotes: form.design?.designNotes,
    },
    submitButtonText: form.submitButtonText ?? "Submit",
    afterSubmitAction: form.afterSubmitAction,
    successMessage:
      form.successMessage ?? "Thank you! Your information has been submitted.",
    redirectUrl: form.redirectUrl ?? "",
    whatsappNumber: form.whatsappNumber ?? "",
    whatsappMessageTemplate: form.whatsappMessageTemplate ?? "",
  };
}

export function applyPatchToDraft(
  prev: LeadFormDraftState,
  patch: CrmFormPatchPayload,
): LeadFormDraftState {
  const nextName = patch.name?.trim() || prev.name;
  const nextSlug =
    patch.slug?.trim() ||
    prev.slug ||
    slugifyFormName(nextName);

  const mergedDesign: CrmFormDesignSpec = {
    ...prev.design,
    ...(patch.design ?? {}),
  };

  let nextFields: CrmFormFieldSpec[] =
    patch.fields && patch.fields.length > 0 ? [...patch.fields] : [...prev.fields];

  if (patch.removeFieldIds && patch.removeFieldIds.length > 0) {
    const removeSet = new Set(patch.removeFieldIds.map((id) => id.toLowerCase()));
    nextFields = nextFields.filter(
      (f) => !removeSet.has(f.id.toLowerCase()) && !removeSet.has(f.label.toLowerCase()),
    );
  }

  if (patch.addFields && patch.addFields.length > 0) {
    for (const incoming of patch.addFields) {
      const existingIdx = nextFields.findIndex(
        (f) =>
          f.id.toLowerCase() === incoming.id.toLowerCase() ||
          f.label.toLowerCase() === incoming.label.toLowerCase(),
      );
      if (existingIdx >= 0) {
        nextFields[existingIdx] = { ...nextFields[existingIdx], ...incoming };
      } else {
        // Place contact fields cleanly near the end or insert custom questions before Full Name if Full Name/Phone are last
        const firstContactIdx = nextFields.findIndex(
          (f) => f.mapTo === "name" || f.mapTo === "phone",
        );
        if (
          firstContactIdx >= 0 &&
          incoming.mapTo !== "name" &&
          incoming.mapTo !== "phone"
        ) {
          nextFields.splice(firstContactIdx, 0, incoming);
        } else {
          nextFields.push(incoming);
        }
      }
    }
  }

  return {
    ...prev,
    name: nextName,
    slug: nextSlug,
    title: patch.title !== undefined ? patch.title : prev.title,
    description:
      patch.description !== undefined ? patch.description : prev.description,
    submitButtonText: patch.submitButtonText ?? prev.submitButtonText,
    afterSubmitAction: patch.afterSubmitAction ?? prev.afterSubmitAction,
    successMessage: patch.successMessage ?? prev.successMessage,
    redirectUrl: patch.redirectUrl ?? prev.redirectUrl,
    whatsappNumber: patch.whatsappNumber ?? prev.whatsappNumber,
    whatsappMessageTemplate:
      patch.whatsappMessageTemplate ?? prev.whatsappMessageTemplate,
    design: mergedDesign,
    fields: nextFields.length > 0 ? nextFields : prev.fields,
  };
}

export function buildStudioContextSummary(
  draft: LeadFormDraftState,
  isDirty: boolean,
  formsCount: number,
  activePipelineName?: string,
  activeStageName?: string,
): string {
  const payload = {
    studioStatus: isDirty ? "unsaved_draft" : "saved",
    existingFormsCount: formsCount,
    formId: draft.formId ?? null,
    name: draft.name,
    slug: draft.slug,
    status: draft.status,
    title: draft.title,
    description: draft.description,
    routing: {
      pipeline: activePipelineName ?? draft.pipelineId,
      stage: activeStageName ?? draft.stageId,
      afterSubmitAction: draft.afterSubmitAction,
      whatsappNumber: draft.whatsappNumber || null,
    },
    design: draft.design,
    fields: draft.fields,
    submitButtonText: draft.submitButtonText,
  };
  return `Active Form Studio Spec:\n${JSON.stringify(payload, null, 2)}`.slice(
    0,
    9000,
  );
}
