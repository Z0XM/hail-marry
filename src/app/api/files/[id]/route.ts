import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { deleteFile, getFile } from "@/lib/trip/bookings";

type Ctx = RouteContext<"/api/files/[id]">;

/** Crew-only download of a booking attachment. */
export const GET = handler(async (_req: NextRequest, ctx: Ctx) => {
  await requireUser();
  const f = await getFile(Number((await ctx.params).id));
  return new Response(new Uint8Array(f.data), {
    headers: {
      "content-type": f.mime,
      "content-length": String(f.data.length),
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
});

export const DELETE = handler(async (_req: NextRequest, ctx: Ctx) => {
  await requireUser();
  await deleteFile(Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
