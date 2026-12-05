import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "auto-improve-agents",
  { hours: 6 },
  internal.auto_improve.runScheduledImprovements,
);

crons.interval(
  "run-crm-automations",
  { minutes: 5 },
  internal.crm_automations.tickDueAutomations,
);

crons.interval(
  "process-crm-sequences",
  { minutes: 5 },
  internal.crm.processDueSequenceSteps,
);

export default crons;
