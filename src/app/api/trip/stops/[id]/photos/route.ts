import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { addPhoto } from "@/lib/trip/ledger";

export const POST = handler(async (req: NextRequest, ctx: RouteContext<"/api/trip/stops/[id]/photos">) => {
  const user = await requireUser();
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No file");
  return NextResponse.json({ photo: await addPhoto(user, Number((await ctx.params).id), file) });
});
