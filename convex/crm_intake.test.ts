import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("Omni-Growth CRM Intake (Rotator Links & Lead Forms)", () => {
  it("supports rotator link CRUD, slug uniqueness, round_robin & sequential rotation, click increment, and UTM substitution", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Rotator Co",
    });

    // Create round_robin rotator
    const rotatorId = await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      name: "Summer Promo",
      slug: "Summer Promo!",
      mode: "round_robin",
      status: "active",
      operators: [
        { name: "Alice", phone: "+62 811-1111-1111" },
        { name: "Bob", phone: "+62 822-2222-2222" },
      ],
      messageTemplate:
        "Hi [oname] ([onumber]), I came from [utm_source]/[utm_medium] campaign [utm_campaign]",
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
    });
    expect(pub).not.toHaveProperty("workspaceId");

    // Click 1 -> Alice
    const click1 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
      utmSource: "ig",
      utmMedium: "cpc",
      utmCampaign: "launch",
    });
    expect(click1.operatorName).toBe("Alice");
    expect(click1.phone).toBe("6281111111111");
    expect(click1.waUrl).toContain("https://wa.me/6281111111111?text=");
    expect(decodeURIComponent(click1.waUrl)).toContain(
      "Hi Alice (6281111111111), I came from ig/cpc campaign launch",
    );

    // Click 2 -> Bob
    const click2 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
    });
    expect(click2.operatorName).toBe("Bob");

    // Click 3 -> wraps back to Alice
    const click3 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
    });
    expect(click3.operatorName).toBe("Alice");

    // Switch to sequential mode and verify click count & rotation
    await owner.mutation(api.crm_intake.upsertRotatorLink, {
      workspaceId,
      rotatorId,
      name: "Summer Promo Updated",
      slug: "summer-promo",
      mode: "sequential",
      status: "active",
      operators: [
        { name: "Alice", phone: "+62 811-1111-1111" },
        { name: "Bob", phone: "+62 822-2222-2222" },
      ],
    });
    const click4 = await t.mutation(api.crm_intake.resolveRotatorClick, {
      slug: "summer-promo",
    });
    expect(click4.operatorName).toBe("Bob");

    const updatedList = await owner.query(api.crm_intake.listRotatorLinks, {
      workspaceId,
    });
    expect(updatedList[0]?.clicks).toBe(4);
    expect(updatedList[0]?.nextOperatorIndex).toBe(4);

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
});
