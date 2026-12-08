import "server-only";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Postgres URL. When unset (local dev only) an embedded PGlite DB in ./.data is used. */
  DATABASE_URL: z.string().optional(),
  /** Signs session cookies. Required in production. */
  SESSION_SECRET: z.string().min(32).optional(),
  /** Human-readable admin password. Admin logs in as username "admin". */
  ADMIN_PASSWORD: z.string().min(6).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_MAPS_SERVER_KEY: z.string().optional(),
  /** Browser key + Map ID are read at request time (not NEXT_PUBLIC_) so the Docker image needs no rebuild to change them. */
  GOOGLE_MAPS_BROWSER_KEY: z.string().optional(),
  GOOGLE_MAP_ID: z.string().optional(),
  APP_URL: z.string().url().optional(),
});

const parsed = schema.parse(process.env);
const isProd = parsed.NODE_ENV === "production";
// `next build` imports server modules too; only enforce secrets when actually serving.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";

if (isProd && !isBuild) {
  for (const key of ["DATABASE_URL", "SESSION_SECRET", "ADMIN_PASSWORD"] as const) {
    if (!parsed[key]) throw new Error(`Missing required env var ${key}`);
  }
}

export const env = {
  ...parsed,
  SESSION_SECRET: parsed.SESSION_SECRET ?? "dev-only-insecure-session-secret-change-me-please",
  ADMIN_PASSWORD: parsed.ADMIN_PASSWORD ?? "orange-falcon-dev",
  isProd,
};
