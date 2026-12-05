import { ConvexError, v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { assertSameWorkspace, requireEditorRole, requireMember } from "./lib/auth";
import { assertNotSuspended } from "./lib/billing";
import { cleanText } from "./lib/validation";
import { ensureFreshGoogleToken } from "./lib/integration_tools";

function cleanSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (!slug || slug.length < 2) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Booking URL must be at least 2 characters (letters, numbers, hyphens)",
    });
  }
  return slug;
}

function normalizePhone(raw: string, field = "WhatsApp / Phone"): string {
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

function parseHm(hm: string): number {
  const [hStr, mStr] = hm.split(":");
  const h = Math.min(23, Math.max(0, Number(hStr) || 0));
  const m = Math.min(59, Math.max(0, Number(mStr) || 0));
  return h * 60 + m;
}

function formatHm(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildUtcMsFromLocal(
  dateStr: string,
  minutesFromMidnight: number,
  tzOffsetMinutes: number,
): number {
  const [y, mo, d] = dateStr.split("-").map(Number);
  if (!y || !mo || !d) return NaN;
  const utcMidnight = Date.UTC(y, mo - 1, d, 0, 0, 0, 0);
  return utcMidnight + (minutesFromMidnight - tzOffsetMinutes) * 60_000;
}

export const listBookingPages = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [pages, googleConn] = await Promise.all([
      ctx.db
        .query("crmBookingPages")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(50),
      ctx.db
        .query("workspaceConnections")
        .withIndex("by_workspace_provider", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("provider", "google"),
        )
        .first(),
    ]);
    return {
      pages: pages.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      googleConnected: Boolean(googleConn),
      googleEmail: googleConn?.accountLabel ?? undefined,
    };
  },
});

export const saveBookingPage = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    pageId: v.optional(v.id("crmBookingPages")),
    name: v.string(),
    slug: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    durationMinutes: v.number(),
    bufferMinutes: v.number(),
    workingDays: v.array(v.number()),
    startTime: v.string(),
    endTime: v.string(),
    timezoneOffsetMinutes: v.optional(v.number()),
    locationType: v.union(
      v.literal("in_person"),
      v.literal("google_meet"),
      v.literal("whatsapp_call"),
    ),
    locationLabel: v.optional(v.string()),
    syncGoogleCalendar: v.boolean(),
    accentColor: v.optional(v.string()),
    pipelineId: v.optional(v.id("crmPipelines")),
    stageId: v.optional(v.string()),
    whatsappNumber: v.optional(v.string()),
    status: v.optional(v.union(v.literal("active"), v.literal("paused"))),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const name = cleanText(args.name, "Booking page name", { min: 1, max: 120 });
    const slug = cleanSlug(args.slug);
    const existingSlug = await ctx.db
      .query("crmBookingPages")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existingSlug && existingSlug._id !== args.pageId) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `Booking URL "/book/${slug}" is already taken. Choose another one.`,
      });
    }

    const durationMinutes = Math.min(240, Math.max(10, Math.round(args.durationMinutes)));
    const bufferMinutes = Math.min(60, Math.max(0, Math.round(args.bufferMinutes)));
    const workingDays = Array.from(
      new Set(args.workingDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
    ).sort();
    const startMins = parseHm(args.startTime);
    const endMins = parseHm(args.endTime);
    if (endMins <= startMins) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "End time must be after start time",
      });
    }

    const nowIso = new Date().toISOString();
    const fields = {
      name,
      slug,
      title: args.title?.trim().slice(0, 140) || name,
      description: args.description?.trim().slice(0, 600) || undefined,
      durationMinutes,
      bufferMinutes,
      workingDays: workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5],
      startTime: formatHm(startMins),
      endTime: formatHm(endMins),
      timezoneOffsetMinutes: args.timezoneOffsetMinutes ?? 420,
      locationType: args.locationType,
      locationLabel: args.locationLabel?.trim().slice(0, 200) || undefined,
      syncGoogleCalendar: args.syncGoogleCalendar,
      accentColor: args.accentColor?.trim().slice(0, 16) || "#10b981",
      pipelineId: args.pipelineId,
      stageId: args.stageId,
      whatsappNumber: args.whatsappNumber?.trim()
        ? normalizePhone(args.whatsappNumber, "WhatsApp number")
        : undefined,
      status: args.status ?? "active",
      updatedAt: nowIso,
    };

    if (args.pageId) {
      const existing = await ctx.db.get("crmBookingPages", args.pageId);
      if (!existing) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Booking page not found" });
      }
      assertSameWorkspace(args.workspaceId, existing.workspaceId, "Booking page");
      await ctx.db.patch("crmBookingPages", existing._id, fields);
      return existing._id;
    }

    return await ctx.db.insert("crmBookingPages", {
      workspaceId: args.workspaceId,
      ...fields,
      bookingsCount: 0,
      createdAt: nowIso,
    });
  },
});

export const deleteBookingPage = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    pageId: v.id("crmBookingPages"),
  },
  handler: async (ctx, args) => {
    const page = await ctx.db.get("crmBookingPages", args.pageId);
    if (!page) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Booking page not found" });
    }
    assertSameWorkspace(args.workspaceId, page.workspaceId, "Booking page");
    await requireEditorRole(ctx, page.workspaceId);
    await assertNotSuspended(ctx, page.workspaceId);
    await ctx.db.delete("crmBookingPages", page._id);
    return null;
  },
});

export const toggleBlockedDate = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    date: v.string(),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const dateStr = args.date.trim().slice(0, 10);
    const pages = await ctx.db
      .query("crmBookingPages")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(50);

    if (pages.length === 0) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Create a Booking Link first using Set Open Slots.",
      });
    }

    const isCurrentlyBlocked = pages.some((p) => p.blockedDates?.includes(dateStr));
    const nowIso = new Date().toISOString();

    for (const p of pages) {
      const current = p.blockedDates ?? [];
      const next = isCurrentlyBlocked
        ? current.filter((d) => d !== dateStr)
        : Array.from(new Set([...current, dateStr])).slice(-90);
      await ctx.db.patch("crmBookingPages", p._id, {
        blockedDates: next,
        updatedAt: nowIso,
      });
    }
    return { blocked: !isCurrentlyBlocked, date: dateStr };
  },
});

export const listBookings = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [bookings, googleConn] = await Promise.all([
      ctx.db
        .query("crmBookings")
        .withIndex("by_workspace_and_start", (q) => q.eq("workspaceId", args.workspaceId))
        .order("asc")
        .take(300),
      ctx.db
        .query("workspaceConnections")
        .withIndex("by_workspace_provider", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("provider", "google"),
        )
        .first(),
    ]);
    return {
      bookings,
      googleConnected: Boolean(googleConn),
      googleEmail: googleConn?.accountLabel ?? undefined,
    };
  },
});

export const createManualBooking = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    bookingPageId: v.optional(v.id("crmBookingPages")),
    customerName: v.string(),
    customerPhone: v.optional(v.string()),
    customerEmail: v.optional(v.string()),
    startAt: v.string(),
    durationMinutes: v.number(),
    locationLabel: v.optional(v.string()),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    syncGoogleCalendar: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const startMs = Date.parse(args.startAt);
    if (!Number.isFinite(startMs)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid start date/time" });
    }
    const duration = Math.min(240, Math.max(10, Math.round(args.durationMinutes)));
    const endIso = new Date(startMs + duration * 60_000).toISOString();
    const startIso = new Date(startMs).toISOString();
    const nowIso = new Date().toISOString();

    const phone = args.customerPhone?.trim()
      ? normalizePhone(args.customerPhone)
      : undefined;

    const bookingId = await ctx.db.insert("crmBookings", {
      workspaceId: args.workspaceId,
      bookingPageId: args.bookingPageId,
      assignedTo: args.assignedTo,
      customerName: cleanText(args.customerName, "Customer name", { min: 1, max: 120 }),
      customerPhone: phone,
      customerEmail: args.customerEmail?.trim().slice(0, 160) || undefined,
      notes: args.notes?.trim().slice(0, 1000) || undefined,
      startAt: startIso,
      endAt: endIso,
      locationLabel: args.locationLabel?.trim().slice(0, 200) || undefined,
      status: "confirmed",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    if (args.syncGoogleCalendar !== false) {
      await ctx.scheduler.runAfter(0, internal.crm_bookings.syncBookingToGoogleCalendar, {
        bookingId,
      });
    }
    return bookingId;
  },
});

export const updateBookingStatus = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    bookingId: v.id("crmBookings"),
    status: v.union(v.literal("confirmed"), v.literal("completed"), v.literal("cancelled")),
  },
  handler: async (ctx, args) => {
    const booking = await ctx.db.get("crmBookings", args.bookingId);
    if (!booking) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Booking not found" });
    }
    assertSameWorkspace(args.workspaceId, booking.workspaceId, "Booking");
    await requireEditorRole(ctx, booking.workspaceId);
    await assertNotSuspended(ctx, booking.workspaceId);

    await ctx.db.patch("crmBookings", booking._id, {
      status: args.status,
      updatedAt: new Date().toISOString(),
    });
    if (args.status === "cancelled" && booking.googleEventId) {
      await ctx.scheduler.runAfter(0, internal.crm_bookings.removeBookingFromGoogleCalendar, {
        workspaceId: booking.workspaceId,
        googleEventId: booking.googleEventId,
      });
    }
    return null;
  },
});

export const deleteBooking = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    bookingId: v.id("crmBookings"),
  },
  handler: async (ctx, args) => {
    const booking = await ctx.db.get("crmBookings", args.bookingId);
    if (!booking) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Booking not found" });
    }
    assertSameWorkspace(args.workspaceId, booking.workspaceId, "Booking");
    await requireEditorRole(ctx, booking.workspaceId);
    await assertNotSuspended(ctx, booking.workspaceId);

    if (booking.googleEventId) {
      await ctx.scheduler.runAfter(0, internal.crm_bookings.removeBookingFromGoogleCalendar, {
        workspaceId: booking.workspaceId,
        googleEventId: booking.googleEventId,
      });
    }
    await ctx.db.delete("crmBookings", booking._id);
    return null;
  },
});

export const getPublicBookingPage = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const slug = cleanSlug(args.slug);
    const page = await ctx.db
      .query("crmBookingPages")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!page) return null;

    const workspace = await ctx.db.get("workspaces", page.workspaceId);
    const googleConn = await ctx.db
      .query("workspaceConnections")
      .withIndex("by_workspace_provider", (q) =>
        q.eq("workspaceId", page.workspaceId).eq("provider", "google"),
      )
      .first();

    return {
      _id: page._id,
      workspaceName: workspace?.name ?? "Workspace",
      name: page.name,
      slug: page.slug,
      title: page.title ?? page.name,
      description: page.description,
      durationMinutes: page.durationMinutes,
      bufferMinutes: page.bufferMinutes,
      workingDays: page.workingDays,
      startTime: page.startTime,
      endTime: page.endTime,
      timezoneOffsetMinutes: page.timezoneOffsetMinutes,
      locationType: page.locationType,
      locationLabel: page.locationLabel,
      accentColor: page.accentColor ?? "#10b981",
      whatsappNumber: page.whatsappNumber,
      status: page.status,
      googleSynced: Boolean(page.syncGoogleCalendar && googleConn),
    };
  },
});

export const getPageSlotContextInternal = internalQuery({
  args: {
    slug: v.string(),
    date: v.string(),
  },
  handler: async (ctx, args) => {
    const slug = cleanSlug(args.slug);
    const page = await ctx.db
      .query("crmBookingPages")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!page || page.status !== "active") return null;

    const dayStartMs = buildUtcMsFromLocal(args.date, 0, page.timezoneOffsetMinutes);
    if (!Number.isFinite(dayStartMs)) return null;
    const dayEndMs = dayStartMs + 24 * 60 * 60_000;

    const bookings = await ctx.db
      .query("crmBookings")
      .withIndex("by_workspace_and_start", (q) =>
        q
          .eq("workspaceId", page.workspaceId)
          .gte("startAt", new Date(dayStartMs - 12 * 3600_000).toISOString())
          .lte("startAt", new Date(dayEndMs + 12 * 3600_000).toISOString()),
      )
      .take(100);

    const googleConn = page.syncGoogleCalendar
      ? await ctx.db
          .query("workspaceConnections")
          .withIndex("by_workspace_provider", (q) =>
            q.eq("workspaceId", page.workspaceId).eq("provider", "google"),
          )
          .first()
      : null;

    return {
      page,
      dayStartMs,
      dayEndMs,
      busyIntervals: bookings
        .filter((b) => b.status === "confirmed")
        .map((b) => ({
          startMs: Date.parse(b.startAt),
          endMs: Date.parse(b.endAt) + page.bufferMinutes * 60_000,
        })),
      googleConn,
    };
  },
});

export const getPublicAvailableSlots = action({
  args: {
    slug: v.string(),
    date: v.string(),
  },
  handler: async (ctx, args) => {
    const context = await ctx.runQuery(internal.crm_bookings.getPageSlotContextInternal, {
      slug: args.slug,
      date: args.date,
    });
    if (!context) return { slots: [] as Array<{ time: string; startAt: string; endAt: string }> };

    const { page, dayStartMs, dayEndMs, busyIntervals, googleConn } = context;

    // Check weekday & blocked dates in workspace timezone
    if (page.blockedDates?.includes(args.date)) {
      return { slots: [] };
    }
    const localDayCheck = new Date(dayStartMs + page.timezoneOffsetMinutes * 60_000);
    const weekday = localDayCheck.getUTCDay();
    if (!page.workingDays.includes(weekday)) {
      return { slots: [] };
    }

    const allBusy = [...busyIntervals];

    if (googleConn) {
      try {
        const token = await ensureFreshGoogleToken(ctx, googleConn);
        const resp = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            timeMin: new Date(dayStartMs).toISOString(),
            timeMax: new Date(dayEndMs).toISOString(),
            items: [{ id: "primary" }],
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            calendars?: { primary?: { busy?: Array<{ start: string; end: string }> } };
          };
          for (const b of data.calendars?.primary?.busy ?? []) {
            allBusy.push({
              startMs: Date.parse(b.start),
              endMs: Date.parse(b.end) + page.bufferMinutes * 60_000,
            });
          }
        }
      } catch {
        // Fall back gracefully to built-in workspace calendar busy slots.
      }
    }

    const startMins = parseHm(page.startTime);
    const endMins = parseHm(page.endTime);
    const stepMins = page.durationMinutes + page.bufferMinutes;
    const nowMs = Date.now() + 15 * 60_000;
    const slots: Array<{ time: string; startAt: string; endAt: string }> = [];

    for (let m = startMins; m + page.durationMinutes <= endMins; m += stepMins) {
      const slotStartMs = buildUtcMsFromLocal(args.date, m, page.timezoneOffsetMinutes);
      const slotEndMs = slotStartMs + page.durationMinutes * 60_000;
      if (slotStartMs < nowMs) continue;

      const overlaps = allBusy.some(
        (b) => Number.isFinite(b.startMs) && Number.isFinite(b.endMs) && slotStartMs < b.endMs && slotEndMs > b.startMs,
      );
      if (!overlaps) {
        slots.push({
          time: formatHm(m),
          startAt: new Date(slotStartMs).toISOString(),
          endAt: new Date(slotEndMs).toISOString(),
        });
      }
    }

    return { slots };
  },
});

export const createPublicBooking = mutation({
  args: {
    slug: v.string(),
    startAt: v.string(),
    customerName: v.string(),
    customerPhone: v.string(),
    customerEmail: v.optional(v.string()),
    notes: v.optional(v.string()),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const slug = cleanSlug(args.slug);
    const page = await ctx.db
      .query("crmBookingPages")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!page || page.status !== "active") {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "This booking page is unavailable",
      });
    }

    const startMs = Date.parse(args.startAt);
    if (!Number.isFinite(startMs) || startMs < Date.now() - 60_000) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Please choose an upcoming time slot",
      });
    }
    const endMs = startMs + page.durationMinutes * 60_000;
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();

    const existing = await ctx.db
      .query("crmBookings")
      .withIndex("by_workspace_and_start", (q) =>
        q
          .eq("workspaceId", page.workspaceId)
          .gte("startAt", new Date(startMs - 4 * 3600_000).toISOString())
          .lte("startAt", new Date(endMs + 4 * 3600_000).toISOString()),
      )
      .take(50);

    const hasConflict = existing.some(
      (b) =>
        b.status === "confirmed" &&
        startMs < Date.parse(b.endAt) + page.bufferMinutes * 60_000 &&
        endMs > Date.parse(b.startAt),
    );
    if (hasConflict) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Sorry, that time slot was just booked. Please pick another slot.",
      });
    }

    const name = cleanText(args.customerName, "Full name", { min: 1, max: 120 });
    const phone = normalizePhone(args.customerPhone);
    const email = args.customerEmail?.trim().slice(0, 160) || undefined;
    const notes = args.notes?.trim().slice(0, 1000) || undefined;
    const nowIso = new Date().toISOString();

    // Upsert CRM Contact
    let contact = await ctx.db
      .query("crmContacts")
      .withIndex("by_workspace_and_phone", (q) =>
        q.eq("workspaceId", page.workspaceId).eq("phone", phone),
      )
      .first();

    const bookingSummary = `Booked "${page.title ?? page.name}" for ${startIso}${notes ? `\nNotes: ${notes}` : ""}`;
    let contactId: Id<"crmContacts"> | undefined = contact?._id;

    if (contact) {
      const mergedNotes = [contact.notes, bookingSummary].filter(Boolean).join("\n\n").slice(0, 4000);
      await ctx.db.patch("crmContacts", contact._id, {
        ...(email && !contact.email ? { email } : {}),
        notes: mergedNotes,
        ...(args.utmSource ? { utmSource: args.utmSource } : {}),
        ...(args.utmMedium ? { utmMedium: args.utmMedium } : {}),
        ...(args.utmCampaign ? { utmCampaign: args.utmCampaign } : {}),
        updatedAt: nowIso,
      });
    } else {
      let targetPipelineId = page.pipelineId;
      let targetStageId = page.stageId;
      if (!targetPipelineId) {
        const pipelines = await ctx.db
          .query("crmPipelines")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", page.workspaceId))
          .take(10);
        const def = pipelines.find((p) => p.isDefault) ?? pipelines[0];
        if (def) {
          targetPipelineId = def._id;
          targetStageId = targetStageId ?? def.stages[0]?.id ?? "new_lead";
        }
      }
      if (targetPipelineId) {
        contactId = await ctx.db.insert("crmContacts", {
          workspaceId: page.workspaceId,
          name,
          phone,
          email,
          pipelineId: targetPipelineId,
          stageId: targetStageId ?? "new_lead",
          tags: ["booking"],
          notes: bookingSummary,
          source: "form",
          utmSource: args.utmSource,
          utmMedium: args.utmMedium,
          utmCampaign: args.utmCampaign,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    if (contactId) {
      const ws = await ctx.db.get("workspaces", page.workspaceId);
      const createdBy = contact?.assignedTo ?? ws?.ownerId;
      if (createdBy) {
        await ctx.db.insert("crmTasks", {
          workspaceId: page.workspaceId,
          contactId,
          title: `Appointment: ${page.title ?? page.name} (${name})`,
          dueAt: startIso,
          completed: false,
          createdBy,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    const locationLabel =
      page.locationLabel ||
      (page.locationType === "google_meet"
        ? "Google Meet"
        : page.locationType === "whatsapp_call"
          ? "WhatsApp Call"
          : "In-Person");

    const bookingId = await ctx.db.insert("crmBookings", {
      workspaceId: page.workspaceId,
      bookingPageId: page._id,
      bookingPageName: page.name,
      contactId,
      customerName: name,
      customerPhone: phone,
      customerEmail: email,
      notes,
      startAt: startIso,
      endAt: endIso,
      locationLabel,
      status: "confirmed",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await ctx.db.patch("crmBookingPages", page._id, {
      bookingsCount: page.bookingsCount + 1,
      updatedAt: nowIso,
    });

    if (page.syncGoogleCalendar) {
      await ctx.scheduler.runAfter(0, internal.crm_bookings.syncBookingToGoogleCalendar, {
        bookingId,
      });
    }

    const waUrl = page.whatsappNumber
      ? `https://wa.me/${page.whatsappNumber}?text=${encodeURIComponent(
          `Hi! I just booked "${page.title ?? page.name}" for ${new Date(startMs).toLocaleString()}. My name is ${name}.`,
        )}`
      : undefined;

    return {
      bookingId,
      startAt: startIso,
      endAt: endIso,
      locationLabel,
      waUrl,
    };
  },
});

export const getBookingSyncContextInternal = internalQuery({
  args: { bookingId: v.id("crmBookings") },
  handler: async (ctx, args) => {
    const booking = await ctx.db.get("crmBookings", args.bookingId);
    if (!booking) return null;
    const googleConn = await ctx.db
      .query("workspaceConnections")
      .withIndex("by_workspace_provider", (q) =>
        q.eq("workspaceId", booking.workspaceId).eq("provider", "google"),
      )
      .first();
    return { booking, googleConn };
  },
});

export const getGoogleConnInternal = internalQuery({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("workspaceConnections")
      .withIndex("by_workspace_provider", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("provider", "google"),
      )
      .first();
  },
});

export const saveGoogleEventMetadata = internalMutation({
  args: {
    bookingId: v.id("crmBookings"),
    googleEventId: v.string(),
    googleEventLink: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch("crmBookings", args.bookingId, {
      googleEventId: args.googleEventId,
      googleEventLink: args.googleEventLink,
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const syncBookingToGoogleCalendar = internalAction({
  args: { bookingId: v.id("crmBookings") },
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.crm_bookings.getBookingSyncContextInternal, {
      bookingId: args.bookingId,
    });
    if (!data?.googleConn || data.booking.status !== "confirmed") return null;

    try {
      const token = await ensureFreshGoogleToken(ctx, data.googleConn);
      const b = data.booking;
      const resp = await fetch(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            summary: `${b.bookingPageName ? `${b.bookingPageName}: ` : ""}${b.customerName}`,
            location: b.locationLabel,
            description: [
              b.customerPhone ? `WhatsApp: +${b.customerPhone}` : "",
              b.customerEmail ? `Email: ${b.customerEmail}` : "",
              b.notes ? `Notes: ${b.notes}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
            start: { dateTime: b.startAt },
            end: { dateTime: b.endAt },
            ...(b.customerEmail ? { attendees: [{ email: b.customerEmail }] } : {}),
          }),
        },
      );
      if (resp.ok) {
        const created = (await resp.json()) as { id?: string; htmlLink?: string };
        if (created.id) {
          await ctx.runMutation(internal.crm_bookings.saveGoogleEventMetadata, {
            bookingId: b._id,
            googleEventId: created.id,
            googleEventLink: created.htmlLink,
          });
        }
      }
    } catch (err) {
      console.warn("Google Calendar sync failed:", err);
    }
    return null;
  },
});

export const removeBookingFromGoogleCalendar = internalAction({
  args: {
    workspaceId: v.id("workspaces"),
    googleEventId: v.string(),
  },
  handler: async (ctx, args) => {
    const conn = await ctx.runQuery(internal.crm_bookings.getGoogleConnInternal, {
      workspaceId: args.workspaceId,
    });
    if (!conn) return null;
    try {
      const token = await ensureFreshGoogleToken(ctx, conn);
      await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(args.googleEventId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
    } catch (err) {
      console.warn("Google Calendar delete failed:", err);
    }
    return null;
  },
});
