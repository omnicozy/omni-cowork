/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent_analytics from "../agent_analytics.js";
import type * as agent_files from "../agent_files.js";
import type * as agents from "../agents.js";
import type * as assistant from "../assistant.js";
import type * as audio from "../audio.js";
import type * as auth from "../auth.js";
import type * as auto_improve from "../auto_improve.js";
import type * as billing from "../billing.js";
import type * as channels from "../channels.js";
import type * as connections from "../connections.js";
import type * as crons from "../crons.js";
import type * as discovery from "../discovery.js";
import type * as generate from "../generate.js";
import type * as governance from "../governance.js";
import type * as handoffs from "../handoffs.js";
import type * as http from "../http.js";
import type * as knowledge from "../knowledge.js";
import type * as lib_agent_config from "../lib/agent_config.js";
import type * as lib_assistant_agent_patch from "../lib/assistant_agent_patch.js";
import type * as lib_assistant_prompt from "../lib/assistant_prompt.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_billing from "../lib/billing.js";
import type * as lib_chief_of_staff from "../lib/chief_of_staff.js";
import type * as lib_company_context from "../lib/company_context.js";
import type * as lib_company_rules from "../lib/company_rules.js";
import type * as lib_company_values from "../lib/company_values.js";
import type * as lib_competency from "../lib/competency.js";
import type * as lib_discovery_prompt from "../lib/discovery_prompt.js";
import type * as lib_gateway from "../lib/gateway.js";
import type * as lib_integration_tools from "../lib/integration_tools.js";
import type * as lib_integrations from "../lib/integrations.js";
import type * as lib_knowledge from "../lib/knowledge.js";
import type * as lib_knowledge_runner from "../lib/knowledge_runner.js";
import type * as lib_knowledge_store from "../lib/knowledge_store.js";
import type * as lib_page_context from "../lib/page_context.js";
import type * as lib_personality from "../lib/personality.js";
import type * as lib_plans from "../lib/plans.js";
import type * as lib_project_context from "../lib/project_context.js";
import type * as lib_prompt from "../lib/prompt.js";
import type * as lib_room_limits from "../lib/room_limits.js";
import type * as lib_room_orchestrator from "../lib/room_orchestrator.js";
import type * as lib_room_prompt from "../lib/room_prompt.js";
import type * as lib_run_limits from "../lib/run_limits.js";
import type * as lib_skills from "../lib/skills.js";
import type * as lib_stream_run from "../lib/stream_run.js";
import type * as lib_templates from "../lib/templates.js";
import type * as lib_test_chat_limits from "../lib/test_chat_limits.js";
import type * as lib_validation from "../lib/validation.js";
import type * as lib_web_tools from "../lib/web_tools.js";
import type * as lib_whatsapp_rules from "../lib/whatsapp_rules.js";
import type * as lib_workspace_settings from "../lib/workspace_settings.js";
import type * as meeting from "../meeting.js";
import type * as members from "../members.js";
import type * as ontology from "../ontology.js";
import type * as org from "../org.js";
import type * as project_board from "../project_board.js";
import type * as projects from "../projects.js";
import type * as room_runs from "../room_runs.js";
import type * as rooms from "../rooms.js";
import type * as rules from "../rules.js";
import type * as schema_agents from "../schema/agents.js";
import type * as schema_assistant from "../schema/assistant.js";
import type * as schema_billing from "../schema/billing.js";
import type * as schema_channels from "../schema/channels.js";
import type * as schema_connections from "../schema/connections.js";
import type * as schema_discovery from "../schema/discovery.js";
import type * as schema_governance from "../schema/governance.js";
import type * as schema_knowledge from "../schema/knowledge.js";
import type * as schema_meeting from "../schema/meeting.js";
import type * as schema_ontology from "../schema/ontology.js";
import type * as schema_org from "../schema/org.js";
import type * as schema_page_context from "../schema/page_context.js";
import type * as schema_platform from "../schema/platform.js";
import type * as schema_rooms from "../schema/rooms.js";
import type * as schema_rules from "../schema/rules.js";
import type * as schema_settings from "../schema/settings.js";
import type * as schema_sops from "../schema/sops.js";
import type * as schema_team from "../schema/team.js";
import type * as schema_test_chat from "../schema/test_chat.js";
import type * as schema_values from "../schema/values.js";
import type * as schema_workspaces from "../schema/workspaces.js";
import type * as sops from "../sops.js";
import type * as sops_ai from "../sops_ai.js";
import type * as team from "../team.js";
import type * as team_jd from "../team_jd.js";
import type * as test_chat from "../test_chat.js";
import type * as users from "../users.js";
import type * as values from "../values.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agent_analytics: typeof agent_analytics;
  agent_files: typeof agent_files;
  agents: typeof agents;
  assistant: typeof assistant;
  audio: typeof audio;
  auth: typeof auth;
  auto_improve: typeof auto_improve;
  billing: typeof billing;
  channels: typeof channels;
  connections: typeof connections;
  crons: typeof crons;
  discovery: typeof discovery;
  generate: typeof generate;
  governance: typeof governance;
  handoffs: typeof handoffs;
  http: typeof http;
  knowledge: typeof knowledge;
  "lib/agent_config": typeof lib_agent_config;
  "lib/assistant_agent_patch": typeof lib_assistant_agent_patch;
  "lib/assistant_prompt": typeof lib_assistant_prompt;
  "lib/auth": typeof lib_auth;
  "lib/billing": typeof lib_billing;
  "lib/chief_of_staff": typeof lib_chief_of_staff;
  "lib/company_context": typeof lib_company_context;
  "lib/company_rules": typeof lib_company_rules;
  "lib/company_values": typeof lib_company_values;
  "lib/competency": typeof lib_competency;
  "lib/discovery_prompt": typeof lib_discovery_prompt;
  "lib/gateway": typeof lib_gateway;
  "lib/integration_tools": typeof lib_integration_tools;
  "lib/integrations": typeof lib_integrations;
  "lib/knowledge": typeof lib_knowledge;
  "lib/knowledge_runner": typeof lib_knowledge_runner;
  "lib/knowledge_store": typeof lib_knowledge_store;
  "lib/page_context": typeof lib_page_context;
  "lib/personality": typeof lib_personality;
  "lib/plans": typeof lib_plans;
  "lib/project_context": typeof lib_project_context;
  "lib/prompt": typeof lib_prompt;
  "lib/room_limits": typeof lib_room_limits;
  "lib/room_orchestrator": typeof lib_room_orchestrator;
  "lib/room_prompt": typeof lib_room_prompt;
  "lib/run_limits": typeof lib_run_limits;
  "lib/skills": typeof lib_skills;
  "lib/stream_run": typeof lib_stream_run;
  "lib/templates": typeof lib_templates;
  "lib/test_chat_limits": typeof lib_test_chat_limits;
  "lib/validation": typeof lib_validation;
  "lib/web_tools": typeof lib_web_tools;
  "lib/whatsapp_rules": typeof lib_whatsapp_rules;
  "lib/workspace_settings": typeof lib_workspace_settings;
  meeting: typeof meeting;
  members: typeof members;
  ontology: typeof ontology;
  org: typeof org;
  project_board: typeof project_board;
  projects: typeof projects;
  room_runs: typeof room_runs;
  rooms: typeof rooms;
  rules: typeof rules;
  "schema/agents": typeof schema_agents;
  "schema/assistant": typeof schema_assistant;
  "schema/billing": typeof schema_billing;
  "schema/channels": typeof schema_channels;
  "schema/connections": typeof schema_connections;
  "schema/discovery": typeof schema_discovery;
  "schema/governance": typeof schema_governance;
  "schema/knowledge": typeof schema_knowledge;
  "schema/meeting": typeof schema_meeting;
  "schema/ontology": typeof schema_ontology;
  "schema/org": typeof schema_org;
  "schema/page_context": typeof schema_page_context;
  "schema/platform": typeof schema_platform;
  "schema/rooms": typeof schema_rooms;
  "schema/rules": typeof schema_rules;
  "schema/settings": typeof schema_settings;
  "schema/sops": typeof schema_sops;
  "schema/team": typeof schema_team;
  "schema/test_chat": typeof schema_test_chat;
  "schema/values": typeof schema_values;
  "schema/workspaces": typeof schema_workspaces;
  sops: typeof sops;
  sops_ai: typeof sops_ai;
  team: typeof team;
  team_jd: typeof team_jd;
  test_chat: typeof test_chat;
  users: typeof users;
  values: typeof values;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
