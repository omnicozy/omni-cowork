import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { AlertCircle, ExternalLink, MessageCircle, PauseCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { RotatorWidgetCard } from "@/components/rotator-widget-card.tsx";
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

export default function PublicRotatorRedirectPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();

  const isEmbed = searchParams.get("embed") === "1";
  const viewParam = searchParams.get("view");
  const utmSource = searchParams.get("utm_source") ?? undefined;
  const utmMedium = searchParams.get("utm_medium") ?? undefined;
  const utmCampaign = searchParams.get("utm_campaign") ?? undefined;

  const rotator = useQuery(
    api.crm_intake.getPublicRotatorLink,
    slug ? { slug } : "skip",
  );
  const resolveRotatorClick = useMutation(api.crm_intake.resolveRotatorClick);

  const triggeredRef = useRef(false);
  const embedContainerRef = useRef<HTMLDivElement | null>(null);

  const [floatingOpen, setFloatingOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [waUrl, setWaUrl] = useState<string | null>(null);
  const [operatorName, setOperatorName] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const embedView: "inline" | "floating" =
    viewParam === "inline"
      ? "inline"
      : viewParam === "floating"
        ? "floating"
        : rotator?.widgetDesign?.embedStyle === "inline_card"
          ? "inline"
          : "floating";

  // Keep iframe background transparent in embed mode
  useEffect(() => {
    if (!isEmbed) return;
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, [isEmbed]);

  // Non-embed mode: preserve existing auto-redirect behavior on mount
  useEffect(() => {
    if (isEmbed) return;
    if (!slug || !rotator || rotator.status !== "active") return;
    if (triggeredRef.current) return;
    triggeredRef.current = true;

    void resolveRotatorClick({
      slug,
      utmSource,
      utmMedium,
      utmCampaign,
    })
      .then((res) => {
        setWaUrl(res.waUrl);
        setOperatorName(res.operatorName);
        window.location.replace(res.waUrl);
      })
      .catch((err) => {
        setErrorMsg(getErrorMessage(err, "Unable to open WhatsApp link."));
      });
  }, [
    isEmbed,
    slug,
    rotator,
    utmSource,
    utmMedium,
    utmCampaign,
    resolveRotatorClick,
  ]);

  // Embed postMessage protocol (inline resize & floating toggle)
  useEffect(() => {
    if (!isEmbed || !slug) return;

    if (embedView === "floating") {
      if (!floatingOpen) {
        window.parent.postMessage(
          {
            type: "omni-rotator-toggle",
            slug,
            open: false,
            width: 76,
            height: 76,
          },
          "*",
        );
        return;
      }

      const node = embedContainerRef.current;
      const postOpen = () => {
        const measuredHeight = node
          ? Math.max(240, Math.ceil(node.getBoundingClientRect().height))
          : 420;
        window.parent.postMessage(
          {
            type: "omni-rotator-toggle",
            slug,
            open: true,
            width: 360,
            height: measuredHeight,
          },
          "*",
        );
      };

      postOpen();
      if (!node || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => postOpen());
      observer.observe(node);
      return () => observer.disconnect();
    }

    // Inline view
    const node = embedContainerRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const postInlineHeight = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      window.parent.postMessage(
        { type: "omni-rotator-resize", slug, height },
        "*",
      );
    };
    postInlineHeight();
    const observer = new ResizeObserver(() => postInlineHeight());
    observer.observe(node);
    return () => observer.disconnect();
  }, [isEmbed, slug, embedView, floatingOpen, rotator, waUrl, errorMsg]);

  const handleEmbedCtaClick = async () => {
    if (!slug || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await resolveRotatorClick({
        slug,
        utmSource,
        utmMedium,
        utmCampaign,
      });
      setWaUrl(res.waUrl);
      setOperatorName(res.operatorName);
      window.open(res.waUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setErrorMsg(getErrorMessage(err, "Unable to open WhatsApp link."));
    } finally {
      setSubmitting(false);
    }
  };

  if (isEmbed) {
    if (!slug || rotator === undefined) {
      return null;
    }

    if (rotator === null || rotator.status !== "active") {
      if (embedView === "floating") {
        return null;
      }
      return (
        <div
          ref={embedContainerRef}
          className="flex w-full justify-center bg-transparent p-2"
        >
          <div className="w-full max-w-[400px] rounded-2xl border bg-background/95 p-4 text-center text-sm text-muted-foreground shadow-sm">
            {rotator === null
              ? "This WhatsApp widget is no longer available."
              : "This WhatsApp widget is currently paused."}
          </div>
        </div>
      );
    }

    if (embedView === "floating") {
      const isLeft = rotator.widgetDesign?.position === "bottom_left";
      return (
        <div
          className={cn(
            "flex min-h-screen w-full flex-col justify-end bg-transparent p-2.5",
            isLeft ? "items-start" : "items-end",
          )}
        >
          <div ref={embedContainerRef} className="inline-flex max-w-full">
            <RotatorWidgetCard
              design={rotator.widgetDesign}
              fallbackName={rotator.name}
              operators={rotator.operators}
              mode="floating"
              open={floatingOpen}
              onOpenChange={setFloatingOpen}
              onCtaClick={() => void handleEmbedCtaClick()}
              isSubmitting={submitting}
              fallbackWaUrl={waUrl}
              assignedOperatorName={operatorName}
              errorMsg={errorMsg}
            />
          </div>
        </div>
      );
    }

    return (
      <div
        ref={embedContainerRef}
        className="flex w-full justify-center bg-transparent p-1.5"
      >
        <RotatorWidgetCard
          design={rotator.widgetDesign}
          fallbackName={rotator.name}
          operators={rotator.operators}
          mode="inline"
          open
          onCtaClick={() => void handleEmbedCtaClick()}
          isSubmitting={submitting}
          fallbackWaUrl={waUrl}
          assignedOperatorName={operatorName}
          errorMsg={errorMsg}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      {!slug || rotator === null ? (
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertCircle className="size-5" />
            </div>
            <CardTitle className="text-xl">Link not found</CardTitle>
            <CardDescription>
              This WhatsApp link does not exist or has been removed.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Button asChild variant="outline">
              <Link to="/">Go to home</Link>
            </Button>
          </CardContent>
        </Card>
      ) : rotator === undefined ? (
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Spinner className="size-6 text-primary" />
            <p className="text-sm text-muted-foreground">Loading WhatsApp link...</p>
          </CardContent>
        </Card>
      ) : rotator.status !== "active" ? (
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <PauseCircle className="size-5" />
            </div>
            <CardTitle className="text-xl">{rotator.name}</CardTitle>
            <CardDescription>
              This WhatsApp link is currently paused. Please check back later.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : errorMsg ? (
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertCircle className="size-5" />
            </div>
            <CardTitle className="text-xl">Unable to redirect</CardTitle>
            <CardDescription>{errorMsg}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
              <MessageCircle className="size-5" />
            </div>
            <CardTitle className="text-xl">{rotator.name}</CardTitle>
            <CardDescription>
              {operatorName
                ? `Connecting you to our Company WhatsApp desk (assigned to ${operatorName})...`
                : "Redirecting you to our Company WhatsApp desk..."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
            {!waUrl ? (
              <Spinner className="size-5 text-emerald-600" />
            ) : (
              <Button asChild className="w-full bg-emerald-600 text-white hover:bg-emerald-700">
                <a href={waUrl} rel="noopener noreferrer">
                  <ExternalLink className="mr-2 size-4" />
                  Open WhatsApp
                </a>
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
