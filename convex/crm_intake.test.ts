import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("Omni-Growth CRM Intake (Rotator Links & Lead Forms)", () => {
  it("supports rotator link CRUD, routes all clicks to the Company WhatsApp number (not operators), substitutes templates, and assigns lead ownership + notifications", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const aliceIdentity = t.withIdentity({
      subject: "alice",
      tokenIdentifier: "test|alice",
      name: "Alice",
    });
    await aliceIdentity.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Rotator Co",
    });
    const ownerUser = (await owner.query(api.users.getCurrentUser, {}))!;
    const aliceUser = await t.run(async (ctx) => {
      const u = await ctx.db
        .query("users")
        .withIndex("by_token", (q) => q.eq("tokenIdentifier", "test|alice"))
        .unique();
      if (u) {
        await ctx.db.insert("workspaceMembers", {
          workspaceId,
          userId: u._id,
          role: "member",
          phoneNumber: "6281111111111",
        });
      }
      return u!;
    });

    // Rotator without a configured Company WhatsApp fails cleanly rather than leaking operator phones
    const unconfiguredId = await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      name: "No Company Number Yet",
      slug: "no-company-yet",
      mode: "round_robin",
      status: "active",
      operators: [{ name: "Alice", phone: "+62 811-1111-1111", userId: aliceUser._id }],
    });
    await expect(
      t.mutation(api.crm_intake.resolveRotatorClick, { slug: "no-company-yet" }),
    ).rejects.toThrow(/No Company WhatsApp number/);
    await owner.mutation(api.crm_intake.deleteRotatorLink, {
      workspaceId,
      rotatorId: unconfiguredId,
    });

    // Create round_robin rotator pointing to single Company Sales WhatsApp (+62 800-9999-0000)
    const rotatorId = await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      name: "Summer Promo",
      slug: "Summer Promo!",
      mode: "round_robin",
      status: "active",
      companyPhone: "+62 800-9999-0000",
      operators: [
        { name: "Alice", phone: "+62 811-1111-1111", userId: aliceUser._id },
        { name: "Bob", phone: "+62 822-2222-2222", userId: ownerUser._id },
      ],
      messageTemplate:
        "Hi [oname] ([company_number]), I came from [utm_source]/[utm_medium] campaign [utm_campaign]",
    });

    const list = await owner.query(api.crm_intake.listRotatorLinks, {
      workspaceId,
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.slug).toBe("summer-promo");

    // Duplicate slug rejected
    await expect(
      owner.mutation(api.crm_intake.upsertRotatorLink, {
        workspaceId,
        name: "Another Promo",
        slug: "summer-promo",
        mode: "round_robin",
        status: "active",
        companyPhone: "+62 800-9999-0000",
        operators: [{ name: "Charlie", phone: "+62 833-3333-3333" }],
      }),
    ).rejects.toThrow();

    // Public read does not leak workspaceId
    const pub = await t.query(api.crm_intake.getPublicRotatorLink, {
      slug: "summer-promo",
    });
    expect(pub).toEqual({
      name: "Summer Promo",
      slug: "summer-promo",
      status: "active",
      mode: "round_robin",
      widgetDesign: undefined,
      operators: [
        { id: "op_1", name: "Alice", roleLabel: undefined, avatarUrl: null },
        { id: "op_2", name: "Bob", roleLabel: undefined, avatarUrl: null },
      ],
    });
    expect(pub).not.toHaveProperty("workspaceId");

    // Click 1 -> assigns Alice, but redirects waUrl to Company WhatsApp (6280099990000), NOT Alice's phone!
    const click1 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
      utmSource: "ig",
      utmMedium: "cpc",
      utmCampaign: "launch",
    });
    expect(click1.operatorName).toBe("Alice");
    expect(click1.phone).toBe("6280099990000");
    expect(click1.waUrl).toContain("https://wa.me/6280099990000?text=");
    expect(decodeURIComponent(click1.waUrl)).toContain(
      "Hi Alice (6280099990000), I came from ig/cpc campaign launch",
    );
    expect(decodeURIComponent(click1.waUrl)).not.toContain("6281111111111");

    // Click 2 -> assigns Bob, still redirects to Company WhatsApp (6280099990000)
    const click2 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
    });
    expect(click2.operatorName).toBe("Bob");
    expect(click2.phone).toBe("6280099990000");

    // Inbound WhatsApp message from lead containing "Hi Alice..." assigns contact + conv to Alice & emits notification ONLY to Alice's phone!
    const channelId = await t.run(async (ctx) => {
      return await ctx.db.insert("whatsappChannels", {
        workspaceId,
        scope: "workspace",
        label: "Company Sales WA",
        status: "connected",
        phoneNumber: "+6280099990000",
        autoReplyEnabled: true,
        ignoreGroups: true,
        dailyLimitEnabled: false,
        dailyLimitCount: 100,
        dailySentCount: 0,
        scheduleEnabled: false,
        activeDays: [1, 2, 3, 4, 5],
        startHour: 9,
        endHour: 18,
        timezoneOffsetMinutes: 420,
        updatedAt: new Date().toISOString(),
      });
    });

    const inbound = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "628999000111@s.whatsapp.net",
      senderName: "Bima Prospect",
      content: "Hi Alice (6280099990000), I came from ig/cpc campaign launch",
    });
    expect(inbound.operatorNotifications).toHaveLength(1);
    expect(inbound.operatorNotifications[0]?.phone).toBe("6281111111111");
    expect(inbound.operatorNotifications[0]?.text).toContain("Bima Prospect");

    const contactsAfter = await owner.query(api.crm.listContacts, { workspaceId });
    const bima = contactsAfter.find((c) => c.name === "Bima Prospect");
    expect(bima?.assignedTo).toBe(aliceUser._id);
    expect(bima?.assignedOperatorName).toBe("Alice");

    // Escalation message notifies the assigned operator's notification number
    const escInbound = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "628999000111@s.whatsapp.net",
      senderName: "Bima Prospect",
      content: "Can I speak to a manager for custom urgent pricing?",
    });
    expect(escInbound.escalated).toBe(true);
    expect(escInbound.operatorNotifications[0]?.phone).toBe("6281111111111");
    expect(escInbound.operatorNotifications[0]?.text).toContain("Escalation Alert");

    // Switch to sequential mode and verify click count & rotation
    await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      rotatorId,
      name: "Summer Promo Updated",
      slug: "summer-promo",
      mode: "sequential",
      status: "active",
      companyChannelId: channelId,
      operators: [
        { name: "Alice", phone: "+62 811-1111-1111" },
        { name: "Bob", phone: "+62 822-2222-2222" },
      ],
    });
    const click3 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
    });
    expect(click3.operatorName).toBe("Alice");
    expect(click3.phone).toBe("6280099990000");

    const updatedList = await owner.query(api.crm_intake.listRotatorLinks, {
      workspaceId,
    });
    expect(updatedList[0]?.clicks).toBe(3);
    expect(updatedList[0]?.nextOperatorIndex).toBe(3);

    // Delete rotator
    await owner.mutation(api.crm_intake.deleteRotatorLink, {
      workspaceId,
      rotatorId,
    });
    const afterDelete = await owner.query(api.crm_intake.listRotatorLinks, {
      workspaceId,
    });
    expect(afterDelete).toHaveLength(0);
  });

  it("supports lead form CRUD, rejects javascript: redirect URLs, and submits leads into target pipeline stage", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Forms Co",
    });
    const { pipelineId } = await owner.mutation(api.crm.ensureDefaults, {
      workspaceId,
    });

    // Reject javascript: redirect URL
    await expect(
      owner.mutation(api.crm_intake.upsertLeadForm, {
        workspaceId,
        name: "XSS Form",
        slug: "xss-form",
        status: "active",
        pipelineId,
        stageId: "qualified",
        fields: [
          {
            id: "full_name",
            label: "Full Name",
            type: "text",
            required: true,
            mapTo: "name",
          },
        ],
        afterSubmitAction: "redirect",
        redirectUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow();

    // Create valid lead form
    const formId = await owner.mutation(api.crm_intake.upsertLeadForm, {
      workspaceId,
      name: "Consultation Form",
      slug: "consult-form",
      title: "Book a Free Consultation",
      status: "active",
      pipelineId,
      stageId: "qualified",
      fields: [
        {
          id: "full_name",
          label: "Full Name",
          type: "text",
          required: true,
          mapTo: "name",
        },
        {
          id: "phone",
          label: "WhatsApp",
          type: "phone",
          required: true,
          mapTo: "phone",
        },
        {
          id: "email",
          label: "Email",
          type: "email",
          required: false,
          mapTo: "email",
        },
        {
          id: "company",
          label: "Company",
          type: "text",
          required: false,
          mapTo: "company",
        },
        {
          id: "budget",
          label: "Budget Tier",
          type: "select",
          required: true,
          options: ["Starter", "Enterprise"],
          mapTo: "notes",
        },
      ],
      afterSubmitAction: "redirect",
      redirectUrl: "https://example.com/thank-you",
      successMessage: "We will reach out shortly!",
    });

    // Public read does not leak workspaceId or pipelineId
    const pubForm = await t.query(api.crm_intake.getPublicLeadForm, {
      slug: "consult-form",
    });
    expect(pubForm?.title).toBe("Book a Free Consultation");
    expect(pubForm).not.toHaveProperty("workspaceId");
    expect(pubForm).not.toHaveProperty("pipelineId");

    // Submit form -> creates contact in target pipeline stage
    const submitRes = await t.mutation(api.crm_intake.submitPublicLeadForm, {
      slug: "consult-form",
      values: {
        full_name: "Dewi Lestari",
        phone: "+62 813-9999-0000",
        email: "dewi@example.com",
        company: "Nusantara Tech",
        budget: "Enterprise",
      },
      utmSource: "google",
      utmCampaign: "q4-leads",
    });
    expect(submitRes).toEqual({
      afterSubmitAction: "redirect",
      successMessage: "We will reach out shortly!",
      redirectUrl: "https://example.com/thank-you",
      waUrl: undefined,
    });

    // Submit again with same phone -> upserts existing contact
    await t.mutation(api.crm_intake.submitPublicLeadForm, {
      slug: "consult-form",
      values: {
        full_name: "Dewi Lestari",
        phone: "+62 813-9999-0000",
        company: "Nusantara Tech Updated",
        budget: "Starter",
      },
    });

    const contacts = await owner.query(api.crm.listContacts, { workspaceId });
    expect(contacts).toHaveLength(1);
    expect(contacts[0]?.pipelineId).toBe(pipelineId);
    expect(contacts[0]?.stageId).toBe("qualified");
    expect(contacts[0]?.company).toBe("Nusantara Tech Updated");
    expect(contacts[0]?.source).toBe("form");

    const forms = await owner.query(api.crm_intake.listLeadForms, {
      workspaceId,
    });
    expect(forms[0]?.submissionsCount).toBe(2);

    // Delete form
    await owner.mutation(api.crm_intake.deleteLeadForm, {
      workspaceId,
      formId,
    });
    const afterDelete = await owner.query(api.crm_intake.listLeadForms, {
      workspaceId,
    });
    expect(afterDelete).toHaveLength(0);
  });

  it("enforces workspace role authorization and BOLA protections", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Owner",
    });
    const viewer = t.withIdentity({
      subject: "viewer",
      tokenIdentifier: "test|viewer",
      name: "Viewer",
    });
    const outsider = t.withIdentity({
      subject: "outsider",
      tokenIdentifier: "test|outsider",
      name: "Outsider",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const wsA = await owner.mutation(api.workspaces.create, { name: "WS A" });
    const wsB = await outsider.mutation(api.workspaces.create, { name: "WS B" });

    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", {
        workspaceId: wsA,
        userId: viewerId,
        role: "viewer",
      });
    });

    const { pipelineId: pipelineA } = await owner.mutation(
      api.crm.ensureDefaults,
      { workspaceId: wsA },
    );

    const rotatorA = await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId: wsA,
      name: "WS A Rotator",
      slug: "ws-a-rotator",
      mode: "round_robin",
      status: "active",
      operators: [{ name: "Op A", phone: "+62 811-0000-0001" }],
    });

    const formA = await owner.mutation(api.crm_intake.upsertLeadForm, {
      workspaceId: wsA,
      name: "WS A Form",
      slug: "ws-a-form",
      status: "active",
      pipelineId: pipelineA,
      stageId: "new_lead",
      fields: [
        {
          id: "name",
          label: "Name",
          type: "text",
          required: true,
          mapTo: "name",
        },
      ],
      afterSubmitAction: "message",
    });

    // Viewer can list, cannot mutate
    const viewerRotators = await viewer.query(api.crm_intake.listRotatorLinks, {
      workspaceId: wsA,
    });
    expect(viewerRotators).toHaveLength(1);

    await expect(
      viewer.mutation(api.crm_intake.upsertRotatorLink, {
        workspaceId: wsA,
        name: "Blocked",
        slug: "blocked-rotator",
        mode: "round_robin",
        status: "active",
        operators: [{ name: "Op", phone: "+62 811-0000-0002" }],
      }),
    ).rejects.toThrow();

    await expect(
      viewer.mutation(api.crm_intake.deleteLeadForm, {
        workspaceId: wsA,
        formId: formA,
      }),
    ).rejects.toThrow();

    // Outsider BOLA checks
    await expect(
      outsider.query(api.crm_intake.listRotatorLinks, { workspaceId: wsA }),
    ).rejects.toThrow();

    await expect(
      outsider.mutation(api.crm_intake.deleteRotatorLink, {
        workspaceId: wsB,
        rotatorId: rotatorA,
      }),
    ).rejects.toThrow();

    await expect(
      outsider.mutation(api.crm_intake.upsertLeadForm, {
        workspaceId: wsB,
        name: "Cross-WS Form",
        slug: "cross-ws-form",
        status: "active",
        pipelineId: pipelineA,
        stageId: "new_lead",
        fields: [
          {
            id: "name",
            label: "Name",
            type: "text",
            required: true,
            mapTo: "name",
          },
        ],
        afterSubmitAction: "message",
      }),
    ).rejects.toThrow();
  });

  it("calculates server-side quotes, sets dealValue on lead creation, and provisions hidden app rooms", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "quote-owner",
      tokenIdentifier: "test|quote-owner",
      name: "Quote Owner",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Quote Studio Workspace",
    });
    await owner.mutation(api.crm.ensureDefaults, { workspaceId });
    const pipelines = await owner.query(api.crm.listPipelines, { workspaceId });
    const pipeline = pipelines[0]!;

    await owner.mutation(api.crm_intake.upsertLeadForm, {
      workspaceId,
      name: "Kitchen Renovation Quote",
      slug: "kitchen-quote",
      status: "active",
      pipelineId: pipeline._id,
      stageId: pipeline.stages[0]!.id,
      design: {
        mode: "quote_calculator",
        layout: "split_hero",
        accentColor: "#10b981",
        surfaceTone: "light",
        currency: "IDR",
        basePrice: 1_000_000,
      },
      fields: [
        { id: "full_name", label: "Name", type: "text", required: true, mapTo: "name" },
        { id: "phone", label: "Phone", type: "phone", required: true, mapTo: "phone" },
        {
          id: "tier",
          label: "Tier",
          type: "radio",
          required: true,
          options: ["Standard", "Premium"],
          pricingMode: "fixed_option",
          optionPrices: { Standard: 2_000_000, Premium: 5_000_000 },
          mapTo: "notes",
        },
        {
          id: "area",
          label: "Area",
          type: "slider",
          required: true,
          min: 5,
          max: 100,
          step: 5,
          unitLabel: "m2",
          pricingMode: "per_unit",
          unitPrice: 500_000,
          mapTo: "notes",
        },
      ],
      afterSubmitAction: "whatsapp",
      whatsappNumber: "+62 812-3333-4444",
      whatsappMessageTemplate: "Hi, I'm {{name}}. My estimate is {{estimate}}.",
    });

    const res = await t.mutation(api.crm_intake.submitPublicLeadForm, {
      slug: "kitchen-quote",
      values: {
        full_name: "Andi Kitchen",
        phone: "+62 813-9999-8888",
        tier: "Premium",
        area: 10,
      },
    });

    // 1,000,000 + 5,000,000 + (10 * 500,000) = 11,000,000
    expect(res.dealValue).toBe(11_000_000);
    expect(res.currency).toBe("IDR");
    expect(res.waUrl).toContain("Andi%20Kitchen");

    const contacts = await owner.query(api.crm.listContacts, { workspaceId });
    const andi = contacts.find((c) => c.name === "Andi Kitchen");
    expect(andi?.dealValue).toBe(11_000_000);
    expect(andi?.currency).toBe("IDR");
    expect(andi?.notes).toContain("Estimated Quote:");

    const appRoomId = await owner.mutation(api.rooms.ensureAppRoom, {
      workspaceId,
      appSlug: "omni-growth",
      name: "Omni-Growth CRM",
    });
    const appRoom = await owner.query(api.rooms.get, { roomId: appRoomId });
    expect(appRoom.roomKind).toBe("app");
    const projectList = await owner.query(api.rooms.list, { workspaceId });
    expect(projectList.some((r) => r._id === appRoomId)).toBe(false);
  });

  it("rotator widgetDesign sanitization, avatar upload URL, and AppSec-hardened getPublicRotatorLink", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "widget-owner",
      tokenIdentifier: "test|widget-owner",
      name: "Widget Owner",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Widget Co",
    });

    // 1. generateRotatorAvatarUploadUrl works for editor
    const uploadUrl = await owner.mutation(
      api.crm_intake.generateRotatorAvatarUploadUrl,
      { workspaceId },
    );
    expect(typeof uploadUrl).toBe("string");

    // 2. Reject invalid hex accentColor
    await expect(
      owner.mutation(api.crm_intake.upsertRotatorLink, {
        workspaceId,
        name: "Bad Color Widget",
        slug: "bad-color-widget",
        mode: "round_robin",
        status: "active",
        companyPhone: "628111000222",
        operators: [{ name: "Sari", phone: "628111000333", active: true }],
        widgetDesign: {
          accentColor: "javascript:alert(1)",
        },
      }),
    ).rejects.toThrow();

    // 3. Create rotator with valid widgetDesign & operator roleLabel
    const rotatorId = await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      name: "Concierge Widget",
      slug: "concierge-widget",
      mode: "round_robin",
      status: "active",
      companyPhone: "628111000222",
      operators: [
        { name: "Sari", phone: "628111000333", active: true, roleLabel: "Senior Advisor" },
        { name: "Budi", phone: "628111000444", active: false, roleLabel: "Offline Rep" },
      ],
      widgetDesign: {
        embedStyle: "floating_bubble",
        position: "bottom_right",
        avatarType: "preset",
        avatarPreset: "concierge",
        brandName: "  Acme Concierge  ",
        greetingTitle: "Chat with us",
        greetingMessage: "We reply in under 2 minutes.",
        ctaLabel: "Start WhatsApp Chat",
        accentColor: "#10b981",
        surfaceTone: "light",
        showOnlineDot: true,
        showOperatorAvatars: true,
      },
    });

    // 4. listRotatorLinks includes widgetAvatarUrl and per-operator avatarUrl
    const links = await owner.query(api.crm_intake.listRotatorLinks, { workspaceId });
    const created = links.find((l) => l._id === rotatorId);
    expect(created?.widgetDesign?.brandName).toBe("Acme Concierge");
    expect(created?.widgetAvatarUrl).toBeNull();
    expect(created?.operators[0]?.avatarUrl).toBeNull();
    expect(created?.operators[0]?.roleLabel).toBe("Senior Advisor");

    // 5. getPublicRotatorLink never exposes phones, userIds, companyPhone, or inactive operators
    const publicData = await t.query(api.crm_intake.getPublicRotatorLink, {
      slug: "concierge-widget",
    });
    expect(publicData).not.toBeNull();
    expect(publicData?.widgetDesign?.brandName).toBe("Acme Concierge");
    expect(publicData?.widgetDesign?.avatarUrl).toBeNull();
    expect((publicData?.widgetDesign as Record<string, unknown>)?.avatarStorageId).toBeUndefined();
    expect((publicData as Record<string, unknown>)?.companyPhone).toBeUndefined();
    expect((publicData as Record<string, unknown>)?.companyChannelId).toBeUndefined();
    expect(publicData?.operators).toHaveLength(1);
    expect(publicData?.operators[0]).toEqual({
      id: "op_1",
      name: "Sari",
      roleLabel: "Senior Advisor",
      avatarUrl: null,
    });
    expect((publicData?.operators[0] as Record<string, unknown>)?.phone).toBeUndefined();

    // 6. When showOperatorAvatars is false, public operators array is empty
    await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      rotatorId,
      name: "Concierge Widget",
      slug: "concierge-widget",
      mode: "round_robin",
      status: "active",
      companyPhone: "628111000222",
      operators: [
        { name: "Sari", phone: "628111000333", active: true, roleLabel: "Senior Advisor" },
      ],
      widgetDesign: {
        showOperatorAvatars: false,
      },
    });
    const hiddenOpsPublic = await t.query(api.crm_intake.getPublicRotatorLink, {
      slug: "concierge-widget",
    });
    expect(hiddenOpsPublic?.operators).toEqual([]);
  });
});
