import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";
import { snapshot } from "@/lib/live/hub";

/** Live positions snapshot (polling fallback for the stream). */
export const GET = handler(async () => NextResponse.json(await snapshot(await getCurrentUser())));
