import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
// Design D6: recover outbox rows whose scheduled retry was lost.
crons.interval("outbox sweep", { minutes: 10 }, internal.outbox.sweep, {});
// Retention: delivered outbox rows are deleted after 30 days.
crons.interval("outbox purge", { hours: 24 }, internal.outbox.purgeSettled, {});
export default crons;
