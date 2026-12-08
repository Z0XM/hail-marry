import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";
import { getBundle } from "@/lib/trip/service";

export const GET = handler(async () => NextResponse.json(await getBundle(await getCurrentUser())));
