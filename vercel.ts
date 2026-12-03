import type { VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  crons: [
    // 18:00 UTC is 10 AM Pacific, after NRCS posts the day's SNOTEL values, and 3 AM in Japan, after JMA posts yesterday.
    { path: "/api/cron/daily-snapshot", schedule: "0 18 * * *" },
  ],
};
