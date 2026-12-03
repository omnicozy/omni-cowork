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
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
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
import { getErrorMessage } from "@/lib/errors.ts";

type SubmitResult = {
  afterSubmitAction: "message" | "redirect" | "whatsapp";
  successMessage: string;
  redirectUrl?: string;
  waUrl?: string;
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
    setSubmitting(true);
    try {
      const payloadValues: Record<string, string | number | boolean> = {};
      for (const field of form.fields) {
        const raw = values[field.id] ?? "";
        if (field.type === "number" && raw.trim() !== "") {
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
        utmCampaign,
      });

      setSubmitResult(result);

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

  const wrapperClass = isEmbed
    ? "w-full bg-transparent p-2"
    : "flex min-h-screen items-center justify-center bg-muted/30 p-4";

  const cardClass = isEmbed
    ? "w-full border-0 shadow-none bg-background"
    : "w-full max-w-lg";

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
            <CardTitle className="text-xl">{form.title}</CardTitle>
            <CardDescription className="text-base text-foreground/80">
              {submitResult.successMessage}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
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
      <Card className={cardClass}>
        <CardHeader>
          <CardTitle className="text-xl">{form.title}</CardTitle>
          {form.description && (
            <CardDescription>{form.description}</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {form.fields.map((field) => {
              const value = values[field.id] ?? "";
              const inputId = `field-${field.id}`;

              return (
                <div key={field.id} className="space-y-1.5">
                  <Label htmlFor={inputId}>
                    {field.label}
                    {field.required && (
                      <span className="ml-1 text-destructive">*</span>
                    )}
                  </Label>

                  {field.type === "textarea" ? (
                    <Textarea
                      id={inputId}
                      value={value}
                      onChange={(e) => handleFieldChange(field.id, e.target.value)}
                      placeholder={field.placeholder ?? ""}
                      required={field.required}
                      rows={3}
                    />
                  ) : field.type === "select" ? (
                    <Select
                      value={value}
                      onValueChange={(val) => handleFieldChange(field.id, val)}
                      required={field.required}
                    >
                      <SelectTrigger id={inputId} className="w-full">
                        <SelectValue
                          placeholder={field.placeholder ?? "Select an option"}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {(field.options ?? []).map((opt) => (
                          <SelectItem key={opt} value={opt}>
                            {opt}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id={inputId}
                      type={
                        field.type === "phone"
                          ? "tel"
                          : field.type === "email"
                            ? "email"
                            : field.type === "number"
                              ? "number"
                              : "text"
                      }
                      value={value}
                      onChange={(e) => handleFieldChange(field.id, e.target.value)}
                      placeholder={field.placeholder ?? ""}
                      required={field.required}
                    />
                  )}
                </div>
              );
            })}

            {submitError && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {submitError}
              </div>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="w-full cursor-pointer"
            >
              {submitting && <Spinner className="mr-2 size-4" />}
              {form.submitButtonText}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  };

  return (
    <div ref={containerRef} className={wrapperClass}>
      {renderContent()}
    </div>
  );
}
