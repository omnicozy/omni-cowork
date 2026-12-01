import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { agentTables } from "./schema/agents";
import { roomTables } from "./schema/rooms";
import { testChatTables } from "./schema/test_chat";
import { workspaceTables } from "./schema/workspaces";
import { teamTables } from "./schema/team";
import { orgTables } from "./schema/org";
import { sopTables } from "./schema/sops";
import { ruleTables } from "./schema/rules";
import { valueTables } from "./schema/values";
import { knowledgeTables } from "./schema/knowledge";
import { billingTables } from "./schema/billing";
import { platformTables } from "./schema/platform";
import { settingsTables } from "./schema/settings";
import { governanceTables } from "./schema/governance";
import { assistantTables } from "./schema/assistant";
import { channelTables } from "./schema/channels";
import { discoveryTables } from "./schema/discovery";
import { ontologyTables } from "./schema/ontology";
import { connectionTables } from "./schema/connections";
import { meetingTables } from "./schema/meeting";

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
  ...teamTables,
  ...orgTables,
  ...sopTables,
  ...ruleTables,
  ...valueTables,
  ...knowledgeTables,
  ...billingTables,
  ...platformTables,
  ...settingsTables,
  ...governanceTables,
  ...assistantTables,
  ...channelTables,
  ...discoveryTables,
  ...ontologyTables,
  ...connectionTables,
  ...meetingTables,
});
