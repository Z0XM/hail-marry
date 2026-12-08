import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { fetchList, LinkError, looksLikeMapsLink, resolveLink, resolvePlace } from "@/lib/geo/links";
import { haversineMeters } from "@/lib/geo/polyline";
import { isAllowed } from "@/lib/geo/region";
import { getActiveTrip, getRegion, loadStops } from "@/lib/trip/service";

const NEAR_M = 150;

/** Crew-only: turn a pasted Google Maps link into a place, or a saved list into places. */
export const GET = handler(async (req: NextRequest) => {
  await requireUser();
  const url = req.nextUrl.searchParams.get("url") ?? "";
  if (!looksLikeMapsLink(url)) throw new HttpError(400, "Paste a Google Maps link");
  const region = await getRegion();
  try {
    const { parsed } = await resolveLink(url);
    if (parsed.kind === "place") {
      const place = await resolvePlace(parsed, region.bounds);
      return NextResponse.json({ kind: "place", place, allowed: isAllowed(region.states, place.state, place.lat, place.lng) });
    }
    const list = await fetchList(parsed.listId);
    const db = await getDb();
    const trip = await getActiveTrip(db);
    const stops = trip ? await loadStops(db, trip.id) : [];
    const places = list.places.map((p) => {
      const existing = stops.find((s) => haversineMeters(s, p) < NEAR_M);
      return {
        place: { placeId: null, name: p.name, address: p.address, lat: p.lat, lng: p.lng, state: null },
        allowed: isAllowed(region.states, null, p.lat, p.lng),
        existingStopId: existing?.id ?? null,
        existingName: existing?.name ?? null,
      };
    });
    return NextResponse.json({ kind: "list", title: list.title, places });
  } catch (e) {
    if (e instanceof LinkError) throw new HttpError(422, e.message);
    throw e;
  }
});
