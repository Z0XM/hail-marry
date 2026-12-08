import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { addItems, SUGGESTED } from "@/lib/trip/ledger";
import { getDb } from "@/db";
import { requireActiveTrip } from "@/lib/trip/service";

const body = z.object({
  list: z.enum(["packing", "documents", "car"]),
  /** Add the suggested starter items for this list. */
  suggested: z.boolean().optional(),
  text: z.string().trim().min(1).max(200).optional(),
});

export const POST = handler(async (req: NextRequest) => {
  await requireUser();
  const b = body.parse(await req.json());
  const trip = await requireActiveTrip(await getDb());
  const texts = b.suggested ? SUGGESTED[b.list] : b.text ? [b.text] : [];
  const rows = await addItems(trip.id, b.list, texts);
  return NextResponse.json({ added: rows.length });
});
