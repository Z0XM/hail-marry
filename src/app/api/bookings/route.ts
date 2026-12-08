import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { bookingCreate } from "@/lib/trip/booking-schema";
import { createBooking } from "@/lib/trip/bookings";

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const booking = await createBooking(user, bookingCreate.parse(await req.json()));
  return NextResponse.json({ id: booking.id });
});
