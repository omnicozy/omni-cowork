import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "auto-improve-agents",
  { hours: 6 },
  internal.auto_improve.runScheduledImprovements,
);

export default crons;
