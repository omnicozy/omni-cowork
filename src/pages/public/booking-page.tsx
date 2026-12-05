import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { format, startOfToday } from "date-fns";
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Globe,
  MapPin,
  MessageCircle,
  PauseCircle,
  Phone,
  Video,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Calendar } from "@/components/ui/calendar.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

type SlotItem = {
  time: string;
  startAt: string;
  endAt: string;
};

type ConfirmedBooking = {
  startAt: string;
  endAt: string;
  locationLabel: string;
  waUrl?: string;
};

export default function PublicBookingPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const utmSource = searchParams.get("utm_source") ?? undefined;
  const utmMedium = searchParams.get("utm_medium") ?? undefined;
  const utmCampaign = searchParams.get("utm_campaign") ?? undefined;

  const page = useQuery(
    api.crm_bookings.getPublicBookingPage,
    slug ? { slug } : "skip",
  );
  const fetchSlots = useAction(api.crm_bookings.getPublicAvailableSlots);
  const createBooking = useMutation(api.crm_bookings.createPublicBooking);

  const [selectedDate, setSelectedDate] = useState<Date | undefined>(startOfToday());
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);

  useEffect(() => {
    if (!slug || !page || page.status !== "active" || !selectedDate) {
      setSlots([]);
      return;
    }
    let cancelled = false;
    setLoadingSlots(true);
    setSelectedSlot(null);
    const dateStr = format(selectedDate, "yyyy-MM-dd");
    void fetchSlots({ slug, date: dateStr })
      .then((res) => {
        if (!cancelled) setSlots(res.slots);
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, page, selectedDate, fetchSlots]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !selectedSlot) return;
    setErrorMsg(null);

    if (phone.replace(/\D/g, "").length < 6) {
      setErrorMsg("Please enter a valid WhatsApp / phone number (at least 6 digits).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createBooking({
        slug,
        startAt: selectedSlot.startAt,
        customerName: name.trim(),
        customerPhone: phone.trim(),
        customerEmail: email.trim() || undefined,
        notes: notes.trim() || undefined,
        utmSource,
        utmMedium,
        utmCampaign,
      });
      setConfirmed({
        startAt: res.startAt,
        endAt: res.endAt,
        locationLabel: res.locationLabel,
        waUrl: res.waUrl,
      });
    } catch (error) {
      setErrorMsg(getErrorMessage(error, "Could not complete booking"));
    } finally {
      setSubmitting(false);
    }
  };

  if (page === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <Spinner className="size-7 text-emerald-600" />
      </div>
    );
  }

  if (!slug || page === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <Card className="w-full max-w-md border-slate-200 bg-white text-slate-900">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-red-500/10 text-red-600">
              <AlertCircle className="size-5" />
            </div>
            <CardTitle>Booking Page Not Found</CardTitle>
            <CardDescription className="text-slate-600">
              This booking link does not exist or has been removed.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Button asChild variant="outline">
              <Link to="/">Go to home</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (page.status !== "active") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <Card className="w-full max-w-md border-slate-200 bg-white text-slate-900">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <PauseCircle className="size-5" />
            </div>
            <CardTitle>{page.title}</CardTitle>
            <CardDescription className="text-slate-600">
              Bookings on this page are currently paused.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const accent = page.accentColor || "#10b981";
  const tzHours = Math.round(page.timezoneOffsetMinutes / 60);
  const tzLabel = `GMT${tzHours >= 0 ? `+${tzHours}` : tzHours}`;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 md:p-8">
      <Card
        className="w-full max-w-4xl overflow-hidden border-slate-200 bg-white text-slate-900 shadow-lg"
        style={{ borderTopWidth: 4, borderTopColor: accent }}
      >
        {confirmed ? (
          <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
              <CheckCircle2 className="size-6" />
            </div>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-slate-900">Booking Confirmed!</h1>
              <p className="text-sm text-slate-600">
                We&apos;ve scheduled your session with <span className="font-semibold text-slate-900">{page.workspaceName}</span>.
              </p>
            </div>
            <div className="w-full max-w-sm space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-sm">
              <p className="font-semibold text-slate-900">{page.title}</p>
              <p className="flex items-center gap-2 text-slate-700">
                <CalendarCheck2 className="size-4 text-emerald-600" />
                <span>
                  {format(new Date(confirmed.startAt), "EEEE, MMM d, yyyy")} ·{" "}
                  {format(new Date(confirmed.startAt), "HH:mm")} –{" "}
                  {format(new Date(confirmed.endAt), "HH:mm")}
                </span>
              </p>
              <p className="flex items-center gap-2 text-slate-600">
                <MapPin className="size-4" />
                <span>{confirmed.locationLabel}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {confirmed.waUrl && (
                <Button asChild className="bg-emerald-600 text-white hover:bg-emerald-700">
                  <a href={confirmed.waUrl} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="mr-2 size-4" />
                    Chat on WhatsApp
                  </a>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                onClick={() => {
                  setConfirmed(null);
                  setSelectedSlot(null);
                }}
              >
                Book another time
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid md:grid-cols-[300px_1fr]">
            {/* Left Info Sidebar */}
            <div className="space-y-4 border-b border-slate-200 bg-slate-50/70 p-6 md:border-r md:border-b-0">
              <Badge
                variant="outline"
                style={{ borderColor: `${accent}55`, color: accent, backgroundColor: `${accent}14` }}
                className="text-[11px] font-medium"
              >
                {page.workspaceName}
              </Badge>
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold leading-snug text-slate-900">
                  {page.title}
                </h1>
                {page.description && (
                  <p className="text-sm text-slate-600">{page.description}</p>
                )}
              </div>

              <div className="space-y-2.5 pt-2 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <Clock className="size-4 shrink-0 text-slate-500" />
                  <span>{page.durationMinutes} minutes</span>
                </div>
                <div className="flex items-center gap-2">
                  {page.locationType === "google_meet" ? (
                    <Video className="size-4 shrink-0 text-slate-500" />
                  ) : page.locationType === "whatsapp_call" ? (
                    <Phone className="size-4 shrink-0 text-slate-500" />
                  ) : (
                    <MapPin className="size-4 shrink-0 text-slate-500" />
                  )}
                  <span>
                    {page.locationLabel ||
                      (page.locationType === "google_meet"
                        ? "Google Meet / Online"
                        : page.locationType === "whatsapp_call"
                          ? "WhatsApp Call"
                          : "In-Person")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Globe className="size-4 shrink-0 text-slate-500" />
                  <span>{tzLabel}</span>
                </div>
                {page.googleSynced && (
                  <div className="flex items-center gap-2 text-emerald-700">
                    <CalendarCheck2 className="size-4 shrink-0" />
                    <span>Live availability synced with Google Calendar</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right Slot Picker / Details Form */}
            <div className="p-6">
              {!selectedSlot ? (
                <div className="space-y-4">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Select a Date &amp; Time
                  </h2>
                  <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
                    <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-900 [--accent-foreground:#0f172a] [--accent:#f1f5f9] [--background:#ffffff] [--foreground:#0f172a] [--muted-foreground:#64748b]">
                      <Calendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={setSelectedDate}
                        className="bg-white text-slate-900 dark:bg-white dark:text-slate-900"
                        disabled={(d) => {
                          const today = startOfToday();
                          if (d < today) return true;
                          return !page.workingDays.includes(d.getDay());
                        }}
                      />
                    </div>

                    <div className="space-y-2.5">
                      <p className="text-xs font-medium text-slate-600">
                        {selectedDate
                          ? format(selectedDate, "EEEE, MMM d")
                          : "Choose a date"}
                      </p>
                      {loadingSlots ? (
                        <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                          <Spinner className="size-4" />
                          <span>Checking open times...</span>
                        </div>
                      ) : slots.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                          No open slots left on this day. Please pick another date.
                        </div>
                      ) : (
                        <div className="grid max-h-[290px] grid-cols-2 gap-2 overflow-y-auto pr-1">
                          {slots.map((slot) => (
                            <button
                              key={slot.startAt}
                              type="button"
                              onClick={() => setSelectedSlot(slot)}
                              style={{ borderColor: `${accent}66`, color: accent }}
                              className={cn(
                                "cursor-pointer rounded-lg border bg-white px-3 py-2 text-sm font-semibold tabular-nums transition hover:bg-slate-50",
                              )}
                            >
                              {slot.time}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirm} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Selected Slot</p>
                      <p className="text-sm font-semibold text-slate-900">
                        {format(new Date(selectedSlot.startAt), "EEEE, MMM d, yyyy")} at{" "}
                        {selectedSlot.time} ({tzLabel})
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedSlot(null)}
                      className="h-8 gap-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <ArrowLeft className="size-3.5" />
                      Change Time
                    </Button>
                  </div>

                  {errorMsg && (
                    <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="book-name" className="text-slate-800">
                      Full Name <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      id="book-name"
                      required
                      placeholder="Your full name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 dark:border-slate-300 dark:bg-white dark:text-slate-900"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="book-phone" className="text-slate-800">
                        WhatsApp / Phone <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id="book-phone"
                        type="tel"
                        required
                        placeholder="0812..."
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 dark:border-slate-300 dark:bg-white dark:text-slate-900"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="book-email" className="text-slate-800">
                        Email (optional)
                      </Label>
                      <Input
                        id="book-email"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 dark:border-slate-300 dark:bg-white dark:text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="book-notes" className="text-slate-800">
                      Notes (optional)
                    </Label>
                    <Textarea
                      id="book-notes"
                      rows={3}
                      placeholder="Anything you'd like us to prepare..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 dark:border-slate-300 dark:bg-white dark:text-slate-900"
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={submitting || !name.trim() || !phone.trim()}
                    style={{ backgroundColor: accent }}
                    className="w-full cursor-pointer text-white hover:opacity-90"
                  >
                    {submitting ? "Confirming..." : "Confirm Booking"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
