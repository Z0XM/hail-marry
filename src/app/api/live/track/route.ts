import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { track } from "@/lib/live/hub";

/** Crew-only: a member's driven path over the last N hours. */
export const GET = handler(async (req: NextRequest) => {
  await requireUser();
  const q = z.object({ userId: z.coerce.number().int(), hours: z.coerce.number().min(1).max(24 * 30).default(12) }).parse(Object.fromEntries(req.nextUrl.searchParams));
  return NextResponse.json({ points: await track(q.userId, Date.now() - q.hours * 3600_000) });
});
