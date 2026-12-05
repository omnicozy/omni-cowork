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
import type * as browser_actions from "../browser_actions.js";
import type * as channels from "../channels.js";
import type * as connections from "../connections.js";
import type * as crm from "../crm.js";
import type * as crm_ai from "../crm_ai.js";
import type * as crm_automations from "../crm_automations.js";
import type * as crm_bookings from "../crm_bookings.js";
import type * as crm_copilot from "../crm_copilot.js";
import type * as crm_intake from "../crm_intake.js";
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
import type * as lib_competency from "../lib/competency.js";
import type * as lib_crm_automation_tools from "../lib/crm_automation_tools.js";
import type * as lib_crm_copilot_tools from "../lib/crm_copilot_tools.js";
import type * as lib_crm_form_calc from "../lib/crm_form_calc.js";
import type * as lib_discovery_prompt from "../lib/discovery_prompt.js";
import type * as lib_gateway from "../lib/gateway.js";
import type * as lib_integration_tools from "../lib/integration_tools.js";
import type * as lib_integrations from "../lib/integrations.js";
import type * as lib_knowledge from "../lib/knowledge.js";
import type * as lib_knowledge_runner from "../lib/knowledge_runner.js";
import type * as lib_knowledge_store from "../lib/knowledge_store.js";
import type * as lib_onboarding_script from "../lib/onboarding_script.js";
import type * as lib_page_context from "../lib/page_context.js";
import type * as lib_personality from "../lib/personality.js";
import type * as lib_plans from "../lib/plans.js";
import type * as lib_project_context from "../lib/project_context.js";
import type * as lib_prompt from "../lib/prompt.js";
import type * as lib_proposal_apply from "../lib/proposal_apply.js";
import type * as lib_room_limits from "../lib/room_limits.js";
import type * as lib_room_orchestrator from "../lib/room_orchestrator.js";
import type * as lib_room_prompt from "../lib/room_prompt.js";
import type * as lib_run_limits from "../lib/run_limits.js";
import type * as lib_skills from "../lib/skills.js";
import type * as lib_stream_run from "../lib/stream_run.js";
import type * as lib_templates from "../lib/templates.js";
import type * as lib_test_chat_limits from "../lib/test_chat_limits.js";
import type * as lib_ui_snapshot from "../lib/ui_snapshot.js";
import type * as lib_validation from "../lib/validation.js";
import type * as lib_web_tools from "../lib/web_tools.js";
import type * as lib_whatsapp_rules from "../lib/whatsapp_rules.js";
import type * as lib_workspace_settings from "../lib/workspace_settings.js";
import type * as marketing from "../marketing.js";
import type * as meeting from "../meeting.js";
import type * as members from "../members.js";
import type * as onboarding from "../onboarding.js";
import type * as ontology from "../ontology.js";
import type * as project_board from "../project_board.js";
import type * as projects from "../projects.js";
import type * as room_runs from "../room_runs.js";
import type * as rooms from "../rooms.js";
import type * as rules from "../rules.js";
import type * as saas_admin from "../saas/admin.js";
import type * as saas_auth from "../saas/auth.js";
import type * as saas_engine from "../saas/engine.js";
import type * as saas_gateway from "../saas/gateway.js";
import type * as saas_orders from "../saas/orders.js";
import type * as saas_secrets from "../saas/secrets.js";
import type * as schema_agents from "../schema/agents.js";
import type * as schema_assistant from "../schema/assistant.js";
import type * as schema_billing from "../schema/billing.js";
import type * as schema_channels from "../schema/channels.js";
import type * as schema_connections from "../schema/connections.js";
import type * as schema_crm from "../schema/crm.js";
import type * as schema_discovery from "../schema/discovery.js";
import type * as schema_governance from "../schema/governance.js";
import type * as schema_knowledge from "../schema/knowledge.js";
import type * as schema_marketing from "../schema/marketing.js";
import type * as schema_meeting from "../schema/meeting.js";
import type * as schema_ontology from "../schema/ontology.js";
import type * as schema_page_context from "../schema/page_context.js";
import type * as schema_rooms from "../schema/rooms.js";
import type * as schema_rules from "../schema/rules.js";
import type * as schema_settings from "../schema/settings.js";
import type * as schema_sops from "../schema/sops.js";
import type * as schema_test_chat from "../schema/test_chat.js";
import type * as schema_workspaces from "../schema/workspaces.js";
import type * as sops from "../sops.js";
import type * as sops_ai from "../sops_ai.js";
import type * as test_chat from "../test_chat.js";
import type * as users from "../users.js";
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
  browser_actions: typeof browser_actions;
  channels: typeof channels;
  connections: typeof connections;
  crm: typeof crm;
  crm_ai: typeof crm_ai;
  crm_automations: typeof crm_automations;
  crm_bookings: typeof crm_bookings;
  crm_copilot: typeof crm_copilot;
  crm_intake: typeof crm_intake;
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
  "lib/competency": typeof lib_competency;
  "lib/crm_automation_tools": typeof lib_crm_automation_tools;
  "lib/crm_copilot_tools": typeof lib_crm_copilot_tools;
  "lib/crm_form_calc": typeof lib_crm_form_calc;
  "lib/discovery_prompt": typeof lib_discovery_prompt;
  "lib/gateway": typeof lib_gateway;
  "lib/integration_tools": typeof lib_integration_tools;
  "lib/integrations": typeof lib_integrations;
  "lib/knowledge": typeof lib_knowledge;
  "lib/knowledge_runner": typeof lib_knowledge_runner;
  "lib/knowledge_store": typeof lib_knowledge_store;
  "lib/onboarding_script": typeof lib_onboarding_script;
  "lib/page_context": typeof lib_page_context;
  "lib/personality": typeof lib_personality;
  "lib/plans": typeof lib_plans;
  "lib/project_context": typeof lib_project_context;
  "lib/prompt": typeof lib_prompt;
  "lib/proposal_apply": typeof lib_proposal_apply;
  "lib/room_limits": typeof lib_room_limits;
  "lib/room_orchestrator": typeof lib_room_orchestrator;
  "lib/room_prompt": typeof lib_room_prompt;
  "lib/run_limits": typeof lib_run_limits;
  "lib/skills": typeof lib_skills;
  "lib/stream_run": typeof lib_stream_run;
  "lib/templates": typeof lib_templates;
  "lib/test_chat_limits": typeof lib_test_chat_limits;
  "lib/ui_snapshot": typeof lib_ui_snapshot;
  "lib/validation": typeof lib_validation;
  "lib/web_tools": typeof lib_web_tools;
  "lib/whatsapp_rules": typeof lib_whatsapp_rules;
  "lib/workspace_settings": typeof lib_workspace_settings;
  marketing: typeof marketing;
  meeting: typeof meeting;
  members: typeof members;
  onboarding: typeof onboarding;
  ontology: typeof ontology;
  project_board: typeof project_board;
  projects: typeof projects;
  room_runs: typeof room_runs;
  rooms: typeof rooms;
  rules: typeof rules;
  "saas/admin": typeof saas_admin;
  "saas/auth": typeof saas_auth;
  "saas/engine": typeof saas_engine;
  "saas/gateway": typeof saas_gateway;
  "saas/orders": typeof saas_orders;
  "saas/secrets": typeof saas_secrets;
  "schema/agents": typeof schema_agents;
  "schema/assistant": typeof schema_assistant;
  "schema/billing": typeof schema_billing;
  "schema/channels": typeof schema_channels;
  "schema/connections": typeof schema_connections;
  "schema/crm": typeof schema_crm;
  "schema/discovery": typeof schema_discovery;
  "schema/governance": typeof schema_governance;
  "schema/knowledge": typeof schema_knowledge;
  "schema/marketing": typeof schema_marketing;
  "schema/meeting": typeof schema_meeting;
  "schema/ontology": typeof schema_ontology;
  "schema/page_context": typeof schema_page_context;
  "schema/rooms": typeof schema_rooms;
  "schema/rules": typeof schema_rules;
  "schema/settings": typeof schema_settings;
  "schema/sops": typeof schema_sops;
  "schema/test_chat": typeof schema_test_chat;
  "schema/workspaces": typeof schema_workspaces;
  sops: typeof sops;
  sops_ai: typeof sops_ai;
  test_chat: typeof test_chat;
  users: typeof users;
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
