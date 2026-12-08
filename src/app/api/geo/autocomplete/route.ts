import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { autocomplete, hasGoogle } from "@/lib/geo/google";
import { getRegion } from "@/lib/trip/service";

/** Crew-only: every call costs API quota. */
export const GET = handler(async (req: NextRequest) => {
  await requireUser();
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const session = req.nextUrl.searchParams.get("session") ?? undefined;
  if (q.length < 2) return NextResponse.json({ suggestions: [], enabled: hasGoogle() });
  const region = await getRegion();
  return NextResponse.json({ suggestions: await autocomplete(q, region.bounds, session), enabled: hasGoogle() });
});
