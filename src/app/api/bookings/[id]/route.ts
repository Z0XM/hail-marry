import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { bookingPatch } from "@/lib/trip/booking-schema";
import { deleteBooking, updateBooking } from "@/lib/trip/bookings";

type Ctx = RouteContext<"/api/bookings/[id]">;
const idOf = async (ctx: Ctx) => Number((await ctx.params).id);

export const PATCH = handler(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  await updateBooking(user, await idOf(ctx), bookingPatch.parse(await req.json()));
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  await deleteBooking(user, await idOf(ctx));
  return NextResponse.json({ ok: true });
});
