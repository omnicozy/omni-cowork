import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { searchPassages } from "./lib/knowledge_store";

const modules = import.meta.glob("./**/*.ts");

async function signedIn(t: ReturnType<typeof convexTest>, name: string) {
  const userId = await t.run(async (ctx) => {
    return await ctx.db.insert("users", { name, email: `${name}@test.local` });
  });
  return t.withIdentity({ subject: userId });
}

describe("marketing projects unification", () => {
  it("provisions General (Evergreen) and campaign project rooms with Growth Assistant, excludes them from Office Project Suites, and shares knowledge internally", async () => {
    const t = convexTest(schema, modules);
    const alice = await signedIn(t, "alice");
    const workspaceId = await alice.mutation(api.workspaces.create, {
      name: "Acme Growth",
    });

    const firstEnsure = await alice.mutation(api.marketing.ensureMarketingProjects, {
      workspaceId,
    });
    const secondEnsure = await alice.mutation(api.marketing.ensureMarketingProjects, {
      workspaceId,
    });
    expect(firstEnsure.evergreenRoomId).toBeTruthy();
    expect(secondEnsure.evergreenRoomId).toBe(firstEnsure.evergreenRoomId);

    const created = await alice.mutation(api.marketing.createCampaign, {
      workspaceId,
      name: "Q4 Year-End Discount",
      goal: "50 consultations",
      offerSummary: "20% off annual plans",
      status: "active",
    });
    expect(created.roomId).toBeTruthy();

    // Marketing Projects lists both Evergreen and the Campaign card.
    const marketingProjects = await alice.query(api.marketing.listMarketingProjects, {
      workspaceId,
    });
    expect(marketingProjects.evergreen?.name).toBe("General (Evergreen)");
    expect(marketingProjects.campaigns).toHaveLength(1);
    expect(marketingProjects.campaigns[0]?.name).toBe("Q4 Year-End Discount");
    expect(marketingProjects.campaigns[0]?.utmCampaign).toBe("q4_year_end_discount");

    // Office Project Suites must NOT include marketing projects.
    const officeProjects = await alice.query(api.rooms.list, { workspaceId });
    expect(officeProjects).toHaveLength(0);

    // Campaign project room has Growth Assistant attached and its starter brief doc.
    const roomDetail = await alice.query(api.rooms.get, { roomId: created.roomId });
    expect(roomDetail.marketingKind).toBe("campaign");
    expect(roomDetail.participants.some((p) => p.name === "Growth Assistant")).toBe(true);

    // Toggle Facilitation Mode ON and OFF cleanly on the Campaign room.
    await alice.mutation(api.rooms.setFacilitatorMode, {
      roomId: created.roomId,
      enabled: true,
    });
    const withFacilitation = await alice.query(api.rooms.get, { roomId: created.roomId });
    expect(withFacilitation.facilitatorMode).toBe(true);
    await alice.mutation(api.rooms.setFacilitatorMode, {
      roomId: created.roomId,
      enabled: false,
    });
    const withoutFacilitation = await alice.query(api.rooms.get, { roomId: created.roomId });
    expect(withoutFacilitation.facilitatorMode).toBe(false);

    // Company & Sales & Operations internal search can find Campaign canvas docs and memories.
    await t.run(async (ctx) => {
      await ctx.db.insert("projectMemories", {
        roomId: created.roomId,
        workspaceId,
        kind: "decision",
        text: "Promo code YEAREND20 gives 20% off until Dec 31.",
      });
      const passages = await searchPassages(
        ctx,
        workspaceId,
        "YEAREND20",
        undefined,
        "internal",
      );
      expect(passages).toContain("YEAREND20");
    });
  });
});
