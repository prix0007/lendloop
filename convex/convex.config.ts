import { defineApp } from "convex/server";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import aggregate from "@convex-dev/aggregate/convex.config.js";

const app = defineApp();
app.use(rateLimiter);
// One aggregate component instance per counter family (design D18).
app.use(aggregate, { name: "loansByStatus" });
app.use(aggregate, { name: "activeTools" });
app.use(aggregate, { name: "membershipsByStatus" });
app.use(aggregate, { name: "outboxByStatus" });

export default app;
