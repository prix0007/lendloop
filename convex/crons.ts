import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
// Design D6: recover outbox rows whose scheduled retry was lost.
crons.interval("outbox sweep", { minutes: 10 }, internal.outbox.sweep, {});
export default crons;
