import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { format, isSameDay } from "date-fns";
import {
  Calendar as CalendarIcon,
  CalendarCheck2,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Video,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Calendar } from "@/components/ui/calendar.tsx";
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
import { cn } from "@/lib/utils.ts";

const WEEKDAYS = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
];

const ACCENT_PRESETS = ["#10b981", "#6366f1", "#0ea5e9", "#f59e0b", "#ec4899"];

export default function BookingsTab({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const pagesData = useQuery(api.crm_bookings.listBookingPages, { workspaceId });
  const bookingsData = useQuery(api.crm_bookings.listBookings, { workspaceId });
  const saveBookingPage = useMutation(api.crm_bookings.saveBookingPage);
  const deleteBookingPage = useMutation(api.crm_bookings.deleteBookingPage);
  const toggleBlockedDate = useMutation(api.crm_bookings.toggleBlockedDate);
  const createManualBooking = useMutation(api.crm_bookings.createManualBooking);
  const updateBookingStatus = useMutation(api.crm_bookings.updateBookingStatus);
  const deleteBooking = useMutation(api.crm_bookings.deleteBooking);

  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date());
  const [showAllUpcoming, setShowAllUpcoming] = useState(true);

  // Booking Page Dialog
  const [pageDialogOpen, setPageDialogOpen] = useState(false);
  const [editingPage, setEditingPage] = useState<Doc<"crmBookingPages"> | null>(null);
  const [pageName, setPageName] = useState("");
  const [pageSlug, setPageSlug] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [pageDesc, setPageDesc] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [bufferMinutes, setBufferMinutes] = useState("10");
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [locationType, setLocationType] = useState<"in_person" | "google_meet" | "whatsapp_call">("google_meet");
  const [locationLabel, setLocationLabel] = useState("");
  const [syncGoogleCalendar, setSyncGoogleCalendar] = useState(true);
  const [accentColor, setAccentColor] = useState("#10b981");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [savingPage, setSavingPage] = useState(false);

  // Manual Booking Dialog
  const [manualOpen, setManualOpen] = useState(false);
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [manualStartAt, setManualStartAt] = useState("");
  const [manualDuration, setManualDuration] = useState("30");
  const [manualLocation, setManualLocation] = useState("Google Meet");
  const [manualNotes, setManualNotes] = useState("");
  const [savingManual, setSavingManual] = useState(false);

  const pages = pagesData?.pages ?? [];
  const bookings = bookingsData?.bookings ?? [];
  const googleConnected = Boolean(bookingsData?.googleConnected ?? pagesData?.googleConnected);
  const googleEmail = bookingsData?.googleEmail ?? pagesData?.googleEmail;

  const bookedDates = useMemo(() => {
    return bookings
      .filter((b) => b.status === "confirmed")
      .map((b) => new Date(b.startAt));
  }, [bookings]);

  const blockedDateSet = useMemo(() => {
    const set = new Set<string>();
    for (const p of pages) {
      for (const d of p.blockedDates ?? []) set.add(d);
    }
    return set;
  }, [pages]);

  const selectedDateKey = selectedDate ? format(selectedDate, "yyyy-MM-dd") : null;
  const isSelectedDateBlocked = selectedDateKey ? blockedDateSet.has(selectedDateKey) : false;

  const visibleBookings = useMemo(() => {
    if (showAllUpcoming) {
      return bookings.filter((b) => b.status !== "cancelled");
    }
    if (!selectedDate) return bookings;
    return bookings.filter((b) => isSameDay(new Date(b.startAt), selectedDate));
  }, [bookings, showAllUpcoming, selectedDate]);

  const stats = useMemo(() => {
    const now = new Date();
    const confirmed = bookings.filter((b) => b.status === "confirmed");
    const todayCount = confirmed.filter((b) => isSameDay(new Date(b.startAt), now)).length;
    const completedCount = bookings.filter((b) => b.status === "completed").length;
    return {
      upcoming: confirmed.length,
      today: todayCount,
      completed: completedCount,
    };
  }, [bookings]);

  const openCreatePage = () => {
    setEditingPage(null);
    setPageName("");
    setPageSlug("");
    setPageTitle("");
    setPageDesc("");
    setDurationMinutes("30");
    setBufferMinutes("10");
    setWorkingDays([1, 2, 3, 4, 5, 6]);
    setStartTime("09:00");
    setEndTime("17:00");
    setLocationType("google_meet");
    setLocationLabel("");
    setSyncGoogleCalendar(true);
    setAccentColor("#10b981");
    setWhatsappNumber("");
    setPageDialogOpen(true);
  };

  const openEditPage = (p: Doc<"crmBookingPages">) => {
    setEditingPage(p);
    setPageName(p.name);
    setPageSlug(p.slug);
    setPageTitle(p.title ?? p.name);
    setPageDesc(p.description ?? "");
    setDurationMinutes(String(p.durationMinutes));
    setBufferMinutes(String(p.bufferMinutes));
    setWorkingDays(p.workingDays);
    setStartTime(p.startTime);
    setEndTime(p.endTime);
    setLocationType(p.locationType);
    setLocationLabel(p.locationLabel ?? "");
    setSyncGoogleCalendar(p.syncGoogleCalendar);
    setAccentColor(p.accentColor ?? "#10b981");
    setWhatsappNumber(p.whatsappNumber ?? "");
    setPageDialogOpen(true);
  };

  const handleSavePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pageName.trim() || !pageSlug.trim()) return;
    setSavingPage(true);
    try {
      await saveBookingPage({
        workspaceId,
        pageId: editingPage?._id,
        name: pageName.trim(),
        slug: pageSlug.trim(),
        title: pageTitle.trim() || undefined,
        description: pageDesc.trim() || undefined,
        durationMinutes: Number(durationMinutes) || 30,
        bufferMinutes: Number(bufferMinutes) || 0,
        workingDays,
        startTime,
        endTime,
        locationType,
        locationLabel: locationLabel.trim() || undefined,
        syncGoogleCalendar,
        accentColor,
        whatsappNumber: whatsappNumber.trim() || undefined,
      });
      toast.success(editingPage ? "Booking page updated" : "Booking page created");
      setPageDialogOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save booking page"));
    } finally {
      setSavingPage(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim() || !manualStartAt) return;
    setSavingManual(true);
    try {
      await createManualBooking({
        workspaceId,
        customerName: custName.trim(),
        customerPhone: custPhone.trim() || undefined,
        customerEmail: custEmail.trim() || undefined,
        startAt: new Date(manualStartAt).toISOString(),
        durationMinutes: Number(manualDuration) || 30,
        locationLabel: manualLocation.trim() || undefined,
        notes: manualNotes.trim() || undefined,
        syncGoogleCalendar: googleConnected,
      });
      toast.success("Booking scheduled");
      setCustName("");
      setCustPhone("");
      setCustEmail("");
      setManualNotes("");
      setManualOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not schedule booking"));
    } finally {
      setSavingManual(false);
    }
  };

  const copyBookingLink = async (slug: string) => {
    const url = `${window.location.origin}/book/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Booking link copied");
    } catch {
      toast.error("Could not copy link");
    }
  };

  if (pagesData === undefined || bookingsData === undefined) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6 text-primary" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header & KPI Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Workspace Bookings &amp; Calendar</h2>
            <p className="text-xs text-muted-foreground">
              Dedicated appointment calendar with shareable booking links and optional Google Calendar sync.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {googleConnected ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-emerald-500/40 bg-emerald-500/10 py-1 text-xs text-emerald-700 dark:text-emerald-300"
              >
                <CalendarCheck2 className="size-3.5" />
                <span>Google Synced{googleEmail ? ` (${googleEmail})` : ""}</span>
              </Badge>
            ) : (
              <Button asChild type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
                <Link to={`/w/${workspaceId}/settings`}>
                  <CalendarIcon className="size-3.5 text-muted-foreground" />
                  <span>Connect Google Calendar</span>
                </Link>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openCreatePage}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Link2 className="size-3.5" />
              <span>New Booking Link</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setManualOpen(true)}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Plus className="size-3.5" />
              <span>New Booking</span>
            </Button>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="bg-card/60">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs text-muted-foreground">Upcoming Confirmed</p>
                <p className="text-2xl font-bold tabular-nums">{stats.upcoming}</p>
              </div>
              <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <CalendarCheck2 className="size-4" />
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs text-muted-foreground">Today&apos;s Appointments</p>
                <p className="text-2xl font-bold tabular-nums">{stats.today}</p>
              </div>
              <div className="flex size-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <Clock className="size-4" />
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs text-muted-foreground">Completed</p>
                <p className="text-2xl font-bold tabular-nums">{stats.completed}</p>
              </div>
              <div className="flex size-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Split Calendar & Agenda */}
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Card className="h-fit">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <div>
                <CardTitle className="text-sm font-semibold">Calendar</CardTitle>
                <CardDescription className="text-xs">
                  Click a date to filter or block days off
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => (pages[0] ? openEditPage(pages[0]) : openCreatePage())}
                className="h-7 cursor-pointer gap-1 px-2 text-xs"
              >
                <Clock className="size-3" />
                <span>Set Open Slots</span>
              </Button>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-2.5 pt-0">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => {
                  setSelectedDate(d);
                  if (d) setShowAllUpcoming(false);
                }}
                modifiers={{
                  booked: bookedDates,
                  blocked: Array.from(blockedDateSet).map((d) => new Date(`${d}T00:00:00`)),
                }}
                modifiersClassNames={{
                  booked: "font-bold text-primary underline decoration-primary/60 underline-offset-4",
                  blocked: "line-through text-destructive opacity-70",
                }}
              />
              {selectedDateKey && (
                <Button
                  type="button"
                  size="sm"
                  variant={isSelectedDateBlocked ? "destructive" : "outline"}
                  onClick={() =>
                    void toggleBlockedDate({ workspaceId, date: selectedDateKey })
                      .then((res) =>
                        toast.success(
                          res.blocked
                            ? `Blocked ${selectedDateKey} (no bookings allowed)`
                            : `Unblocked ${selectedDateKey}`,
                        ),
                      )
                      .catch((err) =>
                        toast.error(getErrorMessage(err, "Could not update date")),
                      )
                  }
                  className="w-full cursor-pointer text-xs"
                >
                  {isSelectedDateBlocked
                    ? `Unblock ${format(selectedDate!, "MMM d")}`
                    : `Block ${format(selectedDate!, "MMM d")} (Day Off)`}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant={showAllUpcoming ? "secondary" : "outline"}
                onClick={() => setShowAllUpcoming(true)}
                className="w-full cursor-pointer text-xs"
              >
                Show All Upcoming ({bookings.filter((b) => b.status !== "cancelled").length})
              </Button>
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-sm font-semibold">
                  {showAllUpcoming
                    ? "Upcoming & Recent Agenda"
                    : selectedDate
                      ? `Appointments for ${format(selectedDate, "EEE, MMM d, yyyy")}`
                      : "Appointments"}
                </CardTitle>
                <CardDescription className="text-xs">
                  {visibleBookings.length} {visibleBookings.length === 1 ? "appointment" : "appointments"}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {visibleBookings.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-10 text-center text-muted-foreground">
                  <CalendarIcon className="size-7 opacity-40" />
                  <p className="text-sm font-medium text-foreground">No appointments scheduled</p>
                  <p className="max-w-xs text-xs">
                    Share one of your booking links below or click &ldquo;+ New Booking&rdquo; to schedule manually.
                  </p>
                </div>
              ) : (
                visibleBookings.map((b) => {
                  const start = new Date(b.startAt);
                  const end = new Date(b.endAt);
                  return (
                    <div
                      key={b._id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-3 transition hover:border-primary/40"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex shrink-0 flex-col items-center rounded-md border bg-muted/40 px-2.5 py-1.5 text-center">
                          <span className="text-[10px] font-medium uppercase text-muted-foreground">
                            {format(start, "MMM")}
                          </span>
                          <span className="text-base font-bold leading-none tabular-nums">
                            {format(start, "d")}
                          </span>
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm">{b.customerName}</span>
                            <Badge
                              variant={
                                b.status === "completed"
                                  ? "secondary"
                                  : b.status === "cancelled"
                                    ? "outline"
                                    : "default"
                              }
                              className="h-5 text-[10px] capitalize"
                            >
                              {b.status}
                            </Badge>
                            {b.bookingPageName && (
                              <Badge variant="outline" className="h-5 text-[10px]">
                                {b.bookingPageName}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="size-3" />
                              {format(start, "HH:mm")} – {format(end, "HH:mm")}
                            </span>
                            {b.customerPhone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="size-3" />+{b.customerPhone}
                              </span>
                            )}
                            {b.locationLabel && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="size-3" />
                                {b.locationLabel}
                              </span>
                            )}
                            {b.googleEventLink && (
                              <a
                                href={b.googleEventLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                <ExternalLink className="size-3" />
                                Google Calendar
                              </a>
                            )}
                          </div>
                          {b.notes && (
                            <p className="line-clamp-1 text-xs text-muted-foreground/90">
                              {b.notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {b.status === "confirmed" && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void updateBookingStatus({
                                  workspaceId,
                                  bookingId: b._id,
                                  status: "completed",
                                }).then(() => toast.success("Marked completed"))
                              }
                              className="h-7 cursor-pointer gap-1 px-2 text-xs"
                            >
                              <Check className="size-3 text-emerald-600" />
                              <span>Done</span>
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              title="Cancel booking"
                              aria-label="Cancel booking"
                              onClick={() =>
                                void updateBookingStatus({
                                  workspaceId,
                                  bookingId: b._id,
                                  status: "cancelled",
                                }).then(() => toast.info("Booking cancelled"))
                              }
                              className="size-7 cursor-pointer text-muted-foreground hover:text-amber-600"
                            >
                              <XCircle className="size-3.5" />
                            </Button>
                          </>
                        )}
                        <ConfirmDeleteButton
                          itemType="booking"
                          itemName={b.customerName}
                          size="icon"
                          className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                          onConfirm={() => deleteBooking({ workspaceId, bookingId: b._id })}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Shareable Booking Pages */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold">Shareable Booking Links</CardTitle>
              <CardDescription className="text-xs">
                Send these links on WhatsApp or embed them after a Lead Form so customers pick an open slot themselves.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openCreatePage}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Plus className="size-3.5" />
              <span>Create Booking Link</span>
            </Button>
          </CardHeader>
          <CardContent>
            {pages.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                No booking links yet. Create one for consultations, discovery calls, or property site visits.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {pages.map((p) => (
                  <div
                    key={p._id}
                    className="flex flex-col justify-between rounded-xl border bg-background p-4 shadow-2xs"
                    style={{ borderTopWidth: 3, borderTopColor: p.accentColor ?? "#10b981" }}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-sm leading-snug">{p.name}</h3>
                        <Badge variant="secondary" className="shrink-0 text-[10px]">
                          {p.durationMinutes} min
                        </Badge>
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        /book/{p.slug}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3" />
                          {p.startTime}–{p.endTime}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          {p.locationType === "google_meet" ? (
                            <Video className="size-3" />
                          ) : p.locationType === "whatsapp_call" ? (
                            <Phone className="size-3" />
                          ) : (
                            <MapPin className="size-3" />
                          )}
                          {p.locationType === "google_meet"
                            ? "Google Meet"
                            : p.locationType === "whatsapp_call"
                              ? "WhatsApp Call"
                              : "In-Person"}
                        </span>
                        <span>· {p.bookingsCount} booked</span>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-1.5 border-t pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void copyBookingLink(p.slug)}
                          className="h-7 cursor-pointer gap-1 px-2 text-xs"
                        >
                          <Copy className="size-3" />
                          <span>Copy</span>
                        </Button>
                        <Button asChild type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs">
                          <a href={`/book/${p.slug}`} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="mr-1 size-3" />
                            Open
                          </a>
                        </Button>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => openEditPage(p)}
                          className="size-7 cursor-pointer"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <ConfirmDeleteButton
                          itemType="booking page"
                          itemName={p.name}
                          size="icon"
                          className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                          onConfirm={() => deleteBookingPage({ workspaceId, pageId: p._id })}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Create / Edit Booking Page Dialog */}
      <Dialog open={pageDialogOpen} onOpenChange={setPageDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingPage ? "Edit Booking Link" : "New Booking Link"}</DialogTitle>
            <DialogDescription>
              Set your available days, hours, and meeting format for customers to book directly.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSavePage} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="bp-name">Booking Link Name</Label>
                <Input
                  id="bp-name"
                  required
                  placeholder="e.g. Free Skin Consultation"
                  value={pageName}
                  onChange={(e) => {
                    setPageName(e.target.value);
                    if (!editingPage && !pageSlug) {
                      setPageSlug(
                        e.target.value
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-+|-+$/g, ""),
                      );
                    }
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bp-slug">Booking URL (/book/...)</Label>
                <Input
                  id="bp-slug"
                  required
                  placeholder="free-consultation"
                  value={pageSlug}
                  onChange={(e) => setPageSlug(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="bp-title">Public Headline (optional)</Label>
              <Input
                id="bp-title"
                placeholder="Book a 30-Min Consultation with GlowCare"
                value={pageTitle}
                onChange={(e) => setPageTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="bp-desc">Description (optional)</Label>
              <Textarea
                id="bp-desc"
                rows={2}
                placeholder="What will you cover during this session?"
                value={pageDesc}
                onChange={(e) => setPageDesc(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Working Days</Label>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((w) => {
                  const active = workingDays.includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      onClick={() =>
                        setWorkingDays((prev) =>
                          prev.includes(w.day)
                            ? prev.filter((d) => d !== w.day)
                            : [...prev, w.day],
                        )
                      }
                      className={cn(
                        "cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/30 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="bp-start">Start</Label>
                <Input
                  id="bp-start"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bp-end">End</Label>
                <Input
                  id="bp-end"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Duration</Label>
                <Select value={durationMinutes} onValueChange={setDurationMinutes}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="15">15 min</SelectItem>
                    <SelectItem value="30">30 min</SelectItem>
                    <SelectItem value="45">45 min</SelectItem>
                    <SelectItem value="60">60 min</SelectItem>
                    <SelectItem value="90">90 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Buffer</Label>
                <Select value={bufferMinutes} onValueChange={setBufferMinutes}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">0 min</SelectItem>
                    <SelectItem value="10">10 min</SelectItem>
                    <SelectItem value="15">15 min</SelectItem>
                    <SelectItem value="30">30 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Meeting Type</Label>
                <Select
                  value={locationType}
                  onValueChange={(v) =>
                    setLocationType(v as "in_person" | "google_meet" | "whatsapp_call")
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="google_meet">Google Meet / Online</SelectItem>
                    <SelectItem value="in_person">In-Person / Site Visit</SelectItem>
                    <SelectItem value="whatsapp_call">WhatsApp Call</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="bp-loc">Location / Address Note</Label>
                <Input
                  id="bp-loc"
                  placeholder="e.g. Kemang Clinic / Marketing Gallery"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="bp-wa">WhatsApp Confirmation # (optional)</Label>
                <Input
                  id="bp-wa"
                  placeholder="62812..."
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Accent Color</Label>
                <div className="flex items-center gap-2 pt-1.5">
                  {ACCENT_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAccentColor(c)}
                      style={{ backgroundColor: c }}
                      className={cn(
                        "size-6 cursor-pointer rounded-full border-2 transition",
                        accentColor === c ? "scale-110 border-foreground" : "border-transparent",
                      )}
                      aria-label={`Accent ${c}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
              <div className="space-y-0.5">
                <p className="text-xs font-medium">Two-Way Google Calendar Sync</p>
                <p className="text-[11px] text-muted-foreground">
                  {googleConnected
                    ? "Blocks busy Google Calendar times and auto-creates events."
                    : "Connect Google in Settings → Connections & Defaults to activate sync."}
                </p>
              </div>
              <Switch
                checked={syncGoogleCalendar}
                onCheckedChange={setSyncGoogleCalendar}
                className="cursor-pointer"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPageDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingPage || !pageName.trim() || !pageSlug.trim()}>
                {savingPage ? "Saving..." : editingPage ? "Save Changes" : "Create Booking Link"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manual New Booking Dialog */}
      <Dialog open={manualOpen} onOpenChange={setManualOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Schedule Manual Booking</DialogTitle>
            <DialogDescription>
              Add an appointment directly to this workspace&apos;s calendar.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveManual} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mb-name">Customer Name</Label>
              <Input
                id="mb-name"
                required
                placeholder="e.g. Pak Anton"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="mb-phone">WhatsApp / Phone</Label>
                <Input
                  id="mb-phone"
                  placeholder="0812..."
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mb-email">Email (optional)</Label>
                <Input
                  id="mb-email"
                  type="email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="mb-start">Date &amp; Time</Label>
                <Input
                  id="mb-start"
                  type="datetime-local"
                  required
                  value={manualStartAt}
                  onChange={(e) => setManualStartAt(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Duration (minutes)</Label>
                <Select value={manualDuration} onValueChange={setManualDuration}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="15">15 min</SelectItem>
                    <SelectItem value="30">30 min</SelectItem>
                    <SelectItem value="45">45 min</SelectItem>
                    <SelectItem value="60">60 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mb-loc">Location / Meeting Link</Label>
              <Input
                id="mb-loc"
                value={manualLocation}
                onChange={(e) => setManualLocation(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mb-notes">Notes (optional)</Label>
              <Textarea
                id="mb-notes"
                rows={2}
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setManualOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingManual || !custName.trim() || !manualStartAt}>
                {savingManual ? "Scheduling..." : "Confirm Booking"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
