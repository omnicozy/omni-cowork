import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const asUser = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
  await asUser.mutation(api.users.updateCurrentUser, {});
  const workspaceId = await asUser.mutation(api.workspaces.create, { name: "Acme" });
  const agentId = await asUser.mutation(api.agents.create, { workspaceId, name: "Helper", description: "" });
  return { t, asUser, workspaceId, agentId };
}

describe("knowledge documents", () => {
  it("indexes a document, finds it by search and removes it", async () => {
    const { asUser, workspaceId } = await setup();
    const docId = await asUser.mutation(api.knowledge.addDoc, {
      workspaceId,
      title: "Refund policy",
      body: "Refunds are issued within 14 days of purchase.\n\nShipping is free over 50 dollars.",
    });
    expect(await asUser.query(api.knowledge.preview, { workspaceId, query: "refunds" })).toContain("Refund policy");
    await asUser.mutation(api.knowledge.removeDoc, { docId });
    expect(await asUser.query(api.knowledge.preview, { workspaceId, query: "refunds" })).toBe(
      "No matching documents found.",
    );
  });

  it("keeps documents private to workspace members", async () => {
    const { t, workspaceId } = await setup();
    const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await outsider.mutation(api.users.updateCurrentUser, {});
    await expect(outsider.query(api.knowledge.listDocs, { workspaceId })).rejects.toThrow();
  });
});

describe("agent memory", () => {
  it("respects turning memory off, then saves, dedupes and trims to the limit when enabled", async () => {
    const { t, asUser, workspaceId, agentId } = await setup();
    const remember = (fact: string) => t.mutation(internal.knowledge.runRemember, { workspaceId, agentId, fact });

    await asUser.mutation(api.knowledge.saveSettings, {
      workspaceId,
      ragEnabled: true,
      topK: 4,
      memoryEnabled: false,
      maxMemories: 2,
    });
    expect(await remember("Likes tea")).toMatch(/turned off/);

    await asUser.mutation(api.knowledge.saveSettings, {
      workspaceId,
      ragEnabled: true,
      topK: 4,
      memoryEnabled: true,
      maxMemories: 2,
    });
    expect(await remember("Likes tea")).toBe("Saved to memory.");
    expect(await remember("likes TEA")).toBe("Already remembered.");
    await remember("Works in Berlin");
    await remember("Owns a dog");

    const texts = (await asUser.query(api.knowledge.listMemories, { agentId })).map((m) => m.text);
    expect(texts).toEqual(["Owns a dog", "Works in Berlin"]);
  });

  it("isolates personal user memories per user and workspace", async () => {
    const { t, asUser, workspaceId } = await setup();
    const userB = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await userB.mutation(api.users.updateCurrentUser, {});
    const otherWorkspaceId = await asUser.mutation(api.workspaces.create, { name: "Beta" });

    await asUser.mutation(api.knowledge.addUserMemory, {
      workspaceId,
      text: "Prefer Bahasa Indonesia bullet points",
    });
    await asUser.mutation(api.knowledge.addUserMemory, {
      workspaceId: otherWorkspaceId,
      text: "Only for Beta workspace",
    });

    const mineInAcme = await asUser.query(api.knowledge.listUserMemories, { workspaceId });
    expect(mineInAcme.map((m) => m.text)).toEqual(["Prefer Bahasa Indonesia bullet points"]);
    await expect(userB.query(api.knowledge.listUserMemories, { workspaceId })).rejects.toThrow();

    // Removing another user's note is forbidden even if an outsider somehow passes the ID.
    await expect(userB.mutation(api.knowledge.removeUserMemory, { memoryId: mineInAcme[0]._id })).rejects.toThrow();
  });
});
