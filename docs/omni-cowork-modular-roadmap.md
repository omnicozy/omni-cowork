# OMNI-COWORK Commercial Architecture, North Star UX & Module Roadmap

> **Mandatory North Star Rule:** Every future feature across **Omni-Growth CRM**, **Omni-ERP**, and **Custom Workspace Apps** must conform to Section 0 below. Before shipping any slice, verify the build against the **Build Conformance Checklist**.

---

## 0. North Star Product Blueprint: "Live Stage + Co-Pilot with Hands"

This is OMNI-COWORK's primary app-wide identity (consistent across Project Suites, Meeting Room, CRM, ERP, and Custom Apps):

- **Left Sidebar:** Switch workspaces, rooms, and enabled business apps (`THE WORKSPACE`).
- **Center Pane ("The Live Stage"):** The real interactive work—Inbox, Pipeline, a live interactive Form/Quote Widget preview, Broadcast preview, ERP stock/orders, or Workshop cutting schedule.
- **Right Pane ("Unified Multi-Agent Co-Pilot"):** Every screen outside **The Lounge** (`Agents Roster`, `Agent Builder`, `Company Brain`, `Settings`, `Meeting Room`, `Project Suites`, and every Workspace App like `Omni-Growth`, `Omni-ERP`, custom apps) renders the **same unified multi-agent team chat pane** (backed by its own room or hidden `workspace-office` / app room—never the legacy single-agent sidebar). Users can invite/persist specialists per room (defaulting to Chief of Staff), collapse/re-open the pane anytime via the **Chief of Staff Crown** icon/pill, and toggle live screen tracking & center-pane actions via the persistent colored **`Act`** button in the right-pane header. Both **Admins/Owners** (designing widgets & workflows) and **Staff** (running daily operations) work effortlessly in this **same unified right pane**.

### Mandatory UX Decision 1 — "Follow-Me Mode" (Default Inspector Behavior)
- When a user instructs the Right-Pane Agent to act across the app (even switching tabs, filtering leads, drafting messages, or updating records), the default behavior is **Follow-Me Mode**:
  1. **Live Step-by-Step Action Feed:** The right pane narrates clear human-readable steps as they execute (`Checking Contacts → Switching to Inbox → Staging Pipeline move`).
  2. **Live Center-Pane Synchronization:** The center pane switches tabs/pages and highlights/focuses affected items live so the user watches the agent's hands work—controlled directly via the right-pane header's persistent **`Act`** toggle (green pulse when ON; pause/resume anytime without extra clutter pills in the top bar).
  3. **Safe Autonomy + Approval Gates:** Safe actions (tab navigation, filtering, reading history, drafting) run immediately; high-impact external or irreversible actions (sending broadcasts, moving deals/financial state, deleting, issuing POs) pause with a **1-click Approve / Edit / Skip** checkpoint.

### Mandatory UX Decision 2 — "Talk-to-Design" Interactive Forms & Quote Widgets Studio
- Replace heavy 30-field manual configuration forms with conversational, visual design directly in the Center + Right panes (first target in CRM: **Interactive Lead Forms & Price/Quote Widgets**):
  - **Center Pane Preview:** Renders the live, clickable interactive Form / Calculator / Mini-App (Mobile & Desktop viewports).
  - **Right Pane Co-Pilot Design Loop:** Users can chat in plain language **and upload reference screenshots or sketches** to generate and refine layout, fields, pricing logic, tone/language, and visual styling in real time.
  - **Minimal Essential Controls Only:** Keep the top bar lean (`Publish / Pause`, `Copy Link / Embed`, `Lead Routing Rule`, `Undo / Version History`), relying on chat instead of bloated settings panels.
  - **Zero-Plumbing Wiring:** Designing a form/widget in the Studio automatically wires its public URL (`/f/:slug`), contact creation, pipeline staging, WhatsApp rotator routing, and AI follow-up.

### Mandatory Strategic Goal — The 4 Compounding Moats
Because standalone AI can generate UI/code cheaply, every module build must reinforce these 4 moats rather than shipping isolated "dead" tools:
1. **Zero-Switch System of Action:** Visual design immediately wires live database capture, WhatsApp channels, and pipeline automation in one step.
2. **Closed-Loop Business Memory (`Company Brain`):** Connect outcomes (`Forms → Inbox → Pipeline Won/Lost`) back into `Knowledge Base`, `Memory`, and `Playbooks & Rules` so future designs and replies improve from real company winners.
3. **Observable Trust & Guardrails ("AI with Seatbelts"):** Follow-Me visibility + SOP accuracy checking + RBAC + 1-click HITL approval + Governance audit lineage.
4. **Reusable Vertical "Cartridges":** Package proven domain UI + SOPs + Agent Skills together into deployable industry bundles.

### Build Conformance Checklist (Verify Every New Feature / Slice)
- [ ] Does the Right-Pane Agent stay aware of what is open in the Center Pane?
- [ ] Can the user instruct the Right-Pane Agent to operate the module (with **Follow-Me Mode** tab/item sync & pause/takeover)?
- [ ] Are high-impact or external actions protected by explicit HITL approval + `ConfirmDeleteDialog` + Governance audit logging?
- [ ] Where creation/design is involved (Forms, Widgets, Broadcasts, future Custom Apps), can users design via **chat + screenshot** in the live Center Pane with minimal manual form clutter?
- [ ] Does the feature work effortlessly in the same pane for both Admin setup and daily Staff execution, and feed/read **Company Brain**?

---

## 1. Core Commercial Strategy: "One AI Core, Tailored Workspace Apps"

Every client shares one battle-tested AI engine, while their **THE WORKSPACE** menu only loads the business apps enabled for their company:

- **Shared Core Platform (Identical Across All Clients)**
  - **The Office:** `Agents Roster`, `Project Suites`, `Meeting Room`, `The Lounge`
  - **Company Brain:** `Knowledge Base` (Documents, Memory, Knowledge Graph), `Playbooks & Rules` (SOPs), `Activity & Audits` (Governance & Decision Lineage)
  - **Settings & SaaS Layer:** `Team & Permissions`, `Connections & Defaults`, `Billing & Plan`, and Super Admin (`/admin`) provisioning
- **Modular Workspace Apps (`THE WORKSPACE` menu)**
  - Standard suites (`Omni-Growth`, `Omni-ERP`) and bespoke client apps (e.g., **Workshop Production & Cutting Drawings**) live in self-contained modules.
  - Each company workspace activates only its chosen apps via an `enabledApps` registry—updating or customizing one client's module never breaks or clutters another client's workspace.

### Packaging Strategy: Modular Inside One Platform (Option A)
- Build each Workspace App as an isolated module inside this codebase (with its own schema file, Convex functions, UI folder, and agent tools), gated per workspace.
- **Why:** Single deployment, shared auth/billing/credits/knowledge graph, and the ability to turn a custom-built client solution (e.g., *Workshop Cutting & Production*) into a reusable paid industry add-on later.
- Reserve **external satellite apps (Option B via API/MCP)** only for rare enterprise clients who legally require separate hosting or third-party systems.

---

## 2. The "App Cartridge" Standard (How Every Module Plugs Into Agents)

Every app added under **THE WORKSPACE** must ship with three standard pieces so it connects automatically to Chief of Staff and the agent workforce:

1. **Isolated UI & Navigation Slot**
   - Self-contained frontend folder (e.g., `src/pages/workspace/growth/`, `src/pages/workspace/erp/`, `src/pages/workspace/apps/<app-slug>/`).
   - Registered in a central app catalog with route guards so unauthorized or disabled workspaces cannot access it.
2. **Scoped Data & Safe Business Actions**
   - Dedicated schema module (`convex/schema/<app>.ts`) with strict `workspaceId` scoping on every table and index.
   - Coarse-grained business mutations (not raw CRUD exposure) enforcing RBAC, schema validation, and explicit UI confirmation dialogs (`ConfirmDeleteDialog`) on destructive actions.
3. **Native Agentic Connector**
   - **Domain Tools:** Clean capability tools (like `growth_crm_action` in `convex/lib/integration_tools.ts`) scoped strictly to that workspace and the acting user's permissions.
   - **Page & Context Awareness:** Agents on the right-hand side panel and in Meeting Room know which app screen the user is viewing and can consult **Company Brain** (SOPs + Knowledge Base) before proposing or executing actions.
   - **Human-in-the-Loop (HITL) & Audit Trail:** High-impact or irreversible changes require user approval and log Decision Lineage in Governance.

---

## 3. Track 1 — Modular Workspace Foundation (Pre-Commercial Infrastructure)

Goal: Replace the current static `NAV_GROUPS` / `WORKSPACE_APP_SECTIONS` list (`src/lib/company-nav.ts`, `src/pages/workspace/_components/workspace-sidebar.tsx`) with per-workspace app enablement.

### Planned Deliverables
- [ ] **Workspace App Registry (`convex/schema/workspaces.ts` + `src/lib/workspace-apps.ts`):**
  - Central registry of built-in apps (`omni-growth`, `omni-erp`) and custom vertical/bespoke apps (`slug`, `label`, `icon`, `description`, `category`, `isCustom`, `requiredPlanTier?`).
  - Per-workspace `enabledApps` configuration (defaulting cleanly so existing workspaces keep current behavior).
- [ ] **Dynamic Sidebar & Route Guard:**
  - `workspace-sidebar.tsx` renders **THE WORKSPACE** items dynamically from the workspace's `enabledApps`.
  - `CompanySectionPage` (`src/pages/workspace/company/page.tsx`) blocks disabled app routes and redirects cleanly.
- [ ] **Super Admin App Provisioning (`/admin`):**
  - Toggle which standard or custom apps are enabled for a specific client business/workspace without redeploying or affecting other clients.
  - Support optional custom app branding/labels (e.g., renaming or enabling a client-specific module cleanly).
- [ ] **Shared Agent App-Connector Interface:**
  - Standard registration hook for app tools + live screen context so adding a new app immediately makes Chief of Staff and specialist agents fluent in that app's data and actions.

---

## 4. Track 2 — Omni-Growth CRM Plan

### Already Built (`feat/omni-growth-crm`)
- 7-tab workspace UI (`src/pages/workspace/growth/page.tsx`): **Inbox**, **Pipeline**, **Contacts**, **Links**, **Forms**, **Broadcasts**, **Settings**.
- Multi-tenant Convex schema (`convex/schema/crm.ts`, `convex/schema/channels.ts`) & backend (`convex/crm.ts`, `convex/crm_intake.ts`).
- AI Copilot reply drafting & stage movement suggestions (`convex/crm_ai.ts`) with prompt-injection boundaries (`<untrusted_customer_message>`).
- Public WhatsApp Rotator Links (`/wa/:slug`) & Lead Intake Forms (`/f/:slug`) with UTM tracking.
- Safe **Demo Mode** (`isDemo: true` tagging, amber UI badges, Inbox empty-state quick start, and Settings load/clear with confirmation).

### Next Commercial Phases (Prioritized Per North Star Blueprint)
- [x] **Phase 4A — Right-Pane CRM Co-Pilot with "Follow-Me Mode":**
  - Tool-calling agent bridge allowing the Right-Pane Co-Pilot to query leads/chats, switch CRM tabs (`inbox`, `pipeline`, `contacts`, `links`, `forms`, `broadcasts`) live in the center pane, highlight affected items, stream a step-by-step Action Feed, support Pause / Take Over, and gate risky mutations (bulk sends, stage changes, deletions) with 1-click Approval cards.
- [x] **Phase 4B — "Talk-to-Design" Forms & Price/Quote Widgets Studio:**
  - Upgrade **Forms** tab into a live interactive Center-Pane preview (Mobile/Desktop toggle) driven by chat + screenshot reference uploads from the same Right Pane, keeping minimal top controls (`Publish`, `Copy Link / Embed`, `Lead Routing`, `Undo / Version History`) while auto-wiring live `/f/:slug` intake -> Contacts -> Pipeline -> WhatsApp notification.
- [ ] **Phase 5 — Live Channel Hardening, Broadcast Studio & Attribution:**
  - Production WhatsApp Gateway / WABA webhook hardening, template sync, delivery statuses (sent/delivered/read/failed), and opt-out compliance.
  - Extend Talk-to-Design + Follow-Me preview to **Broadcasts** + time-delayed follow-up sequences + Closed-Loop attribution (`Form / Link` -> `Pipeline velocity` -> `Won revenue` feeding Company Brain).
- [ ] **Phase 6 — Cross-Module CRM-to-ERP Handoff:**
  - When a deal moves to **Won** (if `Omni-ERP` is enabled), offer 1-click **"Create Sales Order / Job Order"** directly into Omni-ERP.

---

## 5. Track 3 — Omni-ERP Plan

Goal: Turn the current `"Soon"` placeholder into an AI-assisted operations, inventory, order, and back-office suite built specifically for SMEs (trading, distribution, services, and workshops).

### Planned Phases
- [ ] **Phase 1 — Master Catalog, Inventory & Warehouse Basics:**
  - Products / Materials / Services catalog (SKUs, units, unit cost, sell price, reorder thresholds).
  - Multi-location stock levels & immutable stock movement ledger (in, out, adjustment, reserved).
  - Low-stock alerts + AI restock recommendations.
- [ ] **Phase 2 — Quotes, Sales Orders & Invoicing:**
  - Convert CRM Won leads (or manual orders) into Quotations -> Sales Orders -> Invoices & Delivery Notes.
  - Payment status tracking (Unpaid, Partial, Paid, Overdue) with WhatsApp reminder integration via Omni-Growth when both apps are enabled.
- [ ] **Phase 3 — Purchasing & Supplier Workflows:**
  - Supplier directory, Purchase Orders (POs), Goods Receipt matching, and vendor bill tracking.
- [ ] **Phase 4 — Operational Cashflow & Approval Governance:**
  - Expense logging, basic Profit/Margin view per order/job, and approval thresholds enforced via Workspace Roles & Decision Lineage.
- [ ] **Phase 5 — AI Back-Office Copilot:**
  - Agents can answer inventory/margin/order questions, draft POs when stock drops below SOP thresholds, and flag overdue receivables (with human confirmation before issuing POs or financial entries).

---

## 6. Track 4 — Custom Client Vertical Apps (e.g. Workshop Production & Cutting Plan)

Goal: Allow OMNI-COWORK to ship client-tailored operational apps under **THE WORKSPACE** that plug straight into the client's AI team.

### Reference Example: Workshop Production & Cutting App (`Omni-Workshop` Prototype)
- **Screens under THE WORKSPACE:**
  - **Job Orders & Queue:** Track client jobs from quote/spec -> material prep -> cutting -> assembly -> QC -> delivery.
  - **Cutting Drawings & Nesting Specs:** Upload DXF/PDF/image cutting drawings, sheet dimensions, material specs, and revision notes.
  - **Production Plan & Machine Schedule:** Daily/weekly board assigning jobs to machines/teams with bottleneck warnings.
  - **Material & Offcut Inventory:** Track raw sheets/bars plus reusable offcuts (optionally syncing with `Omni-ERP` stock).
- **Direct Agentic Integration:**
  - Workshop supervisor asks Chief of Staff: *"Plan tomorrow's cutting queue for urgent jobs using available 18mm plywood."*
  - AI reads Job Orders + Material Stock + Workshop SOPs (from Company Brain), proposes an optimized cutting batch, and highlights missing materials—only committing schedule changes after supervisor confirmation.
- **Commercial Reuse Path:**
  - Ship first as a custom app enabled only for that client (`enabledApps: ["workshop-planner"]`).
  - Refine from real floor usage -> optionally promote to a standard paid vertical add-on for other workshops.

---

## 7. Recommended Execution Sequence

1. **Finish & Merge `feat/omni-growth-crm`:** Complete pre-launch/branch polish and merge Omni-Growth into `main`.
2. **Build Modular Workspace Foundation (Track 1):** Add per-workspace `enabledApps`, dynamic sidebar/route guard, and Super Admin `/admin` app switches.
3. **Build Omni-ERP Phase 1–2 (Track 3) OR First Custom Client App (Track 4):** Pick whichever brings the first paying client live fastest, using the **App Cartridge** contract so agents work out of the box.
4. **Cross-App Workflows & Pre-Launch Security Checklist:** Complete [pre-launch-checklist.md](./pre-launch-checklist.md) items before onboarding live paying tenants publicly.
