import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { agentTables } from "./schema/agents";
import { roomTables } from "./schema/rooms";
import { testChatTables } from "./schema/test_chat";
import { workspaceTables } from "./schema/workspaces";
import { sopTables } from "./schema/sops";
import { ruleTables } from "./schema/rules";
import { knowledgeTables } from "./schema/knowledge";
import { billingTables } from "./schema/billing";
import { settingsTables } from "./schema/settings";
import { governanceTables } from "./schema/governance";
import { assistantTables } from "./schema/assistant";
import { channelTables } from "./schema/channels";
import { discoveryTables } from "./schema/discovery";
import { ontologyTables } from "./schema/ontology";
import { connectionTables } from "./schema/connections";
import { meetingTables } from "./schema/meeting";
import { crmTables } from "./schema/crm";
import { marketingTables } from "./schema/marketing";
import { saasTables } from "./saas/schema";

export default defineSchema({
  ...authTables,
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    tokenIdentifier: v.optional(v.string()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_token", ["tokenIdentifier"]),
  ...workspaceTables,
  ...agentTables,
  ...testChatTables,
  ...roomTables,
  ...sopTables,
  ...ruleTables,
  ...knowledgeTables,
  ...billingTables,
  ...settingsTables,
  ...governanceTables,
  ...assistantTables,
  ...channelTables,
  ...discoveryTables,
  ...ontologyTables,
  ...connectionTables,
  ...meetingTables,
  ...crmTables,
  ...marketingTables,
  ...saasTables,
});
