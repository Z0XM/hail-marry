import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { createTrackingToken, revokeTrackingToken } from "@/lib/live/tracking";

/** Is background tracking set up for me? */
export const GET = handler(async () => {
  const user = await requireUser();
  return NextResponse.json({ enabled: !!user.trackingTokenHash, username: user.username });
});

/** New tracking token (shown once; replaces any old one). */
export const POST = handler(async () => {
  const user = await requireUser();
  const token = await createTrackingToken(user);
  return NextResponse.json({ token, username: user.username });
});

/** Turn background tracking off: the phone app is rejected from now on. */
export const DELETE = handler(async () => {
  const user = await requireUser();
  await revokeTrackingToken(user);
  return NextResponse.json({ ok: true });
});
