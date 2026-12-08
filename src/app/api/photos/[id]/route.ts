import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { deletePhoto, getPhoto } from "@/lib/trip/ledger";

type Ctx = RouteContext<"/api/photos/[id]">;

/** Crew only: photos can show people. */
export const GET = handler(async (_req: NextRequest, ctx: Ctx) => {
  await requireUser();
  const p = await getPhoto(Number((await ctx.params).id));
  return new Response(new Uint8Array(p.data), { headers: { "content-type": p.mime, "cache-control": "private, max-age=86400" } });
});

export const DELETE = handler(async (_req: NextRequest, ctx: Ctx) => {
  await requireUser();
  await deletePhoto(Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
