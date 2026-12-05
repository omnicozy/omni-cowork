import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  PauseCircle,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { CrmFormFieldSpec } from "@/convex/lib/crm_form_calc.ts";
import LeadFormRenderer from "@/components/crm/lead-form-renderer.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

type SubmitResult = {
  afterSubmitAction: "message" | "redirect" | "whatsapp";
  successMessage: string;
  redirectUrl?: string;
  waUrl?: string;
  estimateText?: string;
  dealValue?: number;
  currency?: string;
};

function getSafeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export default function PublicLeadFormPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const isEmbed = searchParams.get("embed") === "1";
  const utmSource = searchParams.get("utm_source") ?? undefined;
  const utmMedium = searchParams.get("utm_medium") ?? undefined;
  const utmCampaign = searchParams.get("utm_campaign") ?? undefined;

  const form = useQuery(
    api.crm_intake.getPublicLeadForm,
    slug ? { slug } : "skip",
  );
  const submitLeadForm = useMutation(api.crm_intake.submitPublicLeadForm);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;

    const postHeight = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      window.parent.postMessage({ type: "omni-form-resize", height }, "*");
    };

    postHeight();
    const observer = new ResizeObserver(() => {
      postHeight();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [form, submitResult, isEmbed]);

  const handleFieldChange = (fieldId: string, nextValue: string) => {
    setValues((prev) => ({ ...prev, [fieldId]: nextValue }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !form) return;

    setSubmitError(null);
    for (const field of form.fields) {
      const raw = (
        values[field.id] ??
        (field.defaultValue !== undefined ? String(field.defaultValue) : "")
      ).trim();
      if (!raw) continue;
      if ((field.type === "phone" || field.mapTo === "phone") && raw.replace(/\D/g, "").length < 6) {
        setSubmitError(`${field.label} must contain at least 6 digits.`);
        return;
      }
      if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
        setSubmitError(`Please enter a valid email address for ${field.label}.`);
        return;
      }
      if (field.type === "url") {
        const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        try {
          const parsed = new URL(candidate);
          if (!parsed.hostname.includes(".")) {
            setSubmitError(`Please enter a valid website URL for ${field.label}.`);
            return;
          }
        } catch {
          setSubmitError(`Please enter a valid website URL for ${field.label}.`);
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const payloadValues: Record<string, string | number | boolean> = {};
      for (const field of form.fields) {
        const raw =
          values[field.id] ??
          (field.defaultValue !== undefined ? String(field.defaultValue) : "");
        if ((field.type === "number" || field.type === "slider") && raw.trim() !== "") {
          const num = Number(raw);
          payloadValues[field.id] = Number.isFinite(num) ? num : raw;
        } else {
          payloadValues[field.id] = raw;
        }
      }

      const result = await submitLeadForm({
        slug,
        values: payloadValues,
        utmSource,
        utmMedium,
        utmCampaign,
      });

      setSubmitResult(result);

      if (typeof window !== "undefined") {
        const w = window as unknown as {
          fbq?: (...a: unknown[]) => void;
          gtag?: (...a: unknown[]) => void;
          ttq?: { track?: (...a: unknown[]) => void };
        };
        if (form.pixels?.metaPixelId && typeof w.fbq === "function") {
          w.fbq("track", "Lead", { content_name: form.name });
        }
        if (form.pixels?.ga4MeasurementId && typeof w.gtag === "function") {
          w.gtag("event", "generate_lead", { form_name: form.name });
        }
        if (form.pixels?.tiktokPixelId && typeof w.ttq?.track === "function") {
          w.ttq.track("SubmitForm", { content_name: form.name });
        }
      }

      if (result.afterSubmitAction === "redirect") {
        const safeUrl = getSafeHttpUrl(result.redirectUrl);
        if (safeUrl) {
          window.location.replace(safeUrl);
        }
      }
    } catch (err) {
      setSubmitError(getErrorMessage(err, "Unable to submit form. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const tone = form?.design?.surfaceTone ?? "light";
  const wrapperClass = isEmbed
    ? "w-full bg-transparent p-2"
    : cn(
        "flex min-h-screen items-center justify-center p-4",
        tone === "dark"
          ? "bg-slate-950"
          : tone === "warm"
            ? "bg-stone-100"
            : "bg-slate-100",
      );

  const cardToneClass =
    tone === "dark"
      ? "border-slate-800 bg-slate-900 text-slate-100"
      : tone === "warm"
        ? "border-amber-200/80 bg-[#fffcf7] text-stone-900"
        : "border-slate-200 bg-white text-slate-900";

  const cardClass = isEmbed
    ? cn("w-full border-0 shadow-none", tone === "dark" ? "bg-slate-900 text-slate-100" : tone === "warm" ? "bg-[#fffcf7] text-stone-900" : "bg-white text-slate-900")
    : form?.design?.layout === "split_hero"
      ? cn("w-full max-w-2xl", cardToneClass)
      : cn("w-full max-w-lg", cardToneClass);

  const renderContent = () => {
    if (!slug || form === null) {
      return (
        <Card className={cardClass}>
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertCircle className="size-5" />
            </div>
            <CardTitle className="text-xl">Form not found</CardTitle>
            <CardDescription>
              This form does not exist or has been removed.
            </CardDescription>
          </CardHeader>
          {!isEmbed && (
            <CardContent className="flex justify-center">
              <Button asChild variant="outline">
                <Link to="/">Go to home</Link>
              </Button>
            </CardContent>
          )}
        </Card>
      );
    }

    if (form === undefined) {
      return (
        <Card className={cardClass}>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Spinner className="size-6 text-primary" />
            <p className="text-sm text-muted-foreground">Loading form...</p>
          </CardContent>
        </Card>
      );
    }

    if (form.status !== "active") {
      return (
        <Card className={cardClass}>
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <PauseCircle className="size-5" />
            </div>
            <CardTitle className="text-xl">{form.title}</CardTitle>
            <CardDescription>
              This form is currently paused and not accepting submissions.
            </CardDescription>
          </CardHeader>
        </Card>
      );
    }

    if (submitResult) {
      const safeRedirect = getSafeHttpUrl(submitResult.redirectUrl);
      return (
        <Card className={cardClass}>
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
              <CheckCircle2 className="size-5" />
            </div>
            <CardTitle className="text-xl">Request Received!</CardTitle>
            <CardDescription
              className={cn(
                "text-base",
                tone === "dark" ? "text-slate-300" : "text-slate-600",
              )}
            >
              {submitResult.successMessage}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
            {submitResult.estimateText && (
              <div className="space-y-1 text-center">
                <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                  {form.design?.estimateLabel?.trim() || "Estimated Quote"}:{" "}
                  {submitResult.estimateText}
                </p>
                {typeof form.design?.depositPercent === "number" &&
                  form.design.depositPercent > 0 &&
                  typeof submitResult.dealValue === "number" && (
                    <p className="text-xs text-slate-600">
                      Estimated {form.design.depositPercent}% Deposit:{" "}
                      <span className="font-semibold text-slate-900">
                        {submitResult.currency ?? form.design?.currency ?? "IDR"}{" "}
                        {Math.round(
                          (submitResult.dealValue * form.design.depositPercent) / 100,
                        ).toLocaleString()}
                      </span>
                    </p>
                  )}
              </div>
            )}
            {submitResult.afterSubmitAction === "whatsapp" && submitResult.waUrl && (
              <Button
                asChild
                className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <a
                  href={submitResult.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="mr-2 size-4" />
                  Open WhatsApp
                </a>
              </Button>
            )}
            {submitResult.afterSubmitAction === "redirect" && safeRedirect && (
              <Button asChild variant="outline" className="w-full">
                <a href={safeRedirect} rel="noopener noreferrer">
                  <ExternalLink className="mr-2 size-4" />
                  Continue
                </a>
              </Button>
            )}
          </CardContent>
        </Card>
      );
    }

    return (
      <LeadFormRenderer
        title={form.title}
        description={form.description}
        fields={form.fields as CrmFormFieldSpec[]}
        design={form.design}
        submitButtonText={form.submitButtonText}
        values={values}
        onChange={handleFieldChange}
        onSubmit={(e) => void handleSubmit(e)}
        submitting={submitting}
        submitError={submitError}
        className={isEmbed ? "border-0 shadow-none" : cardClass}
      />
    );
  };

  return (
    <div ref={containerRef} className={wrapperClass}>
      {renderContent()}
    </div>
  );
}
