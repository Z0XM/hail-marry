import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { addFile } from "@/lib/trip/bookings";

export const POST = handler(async (req: NextRequest, ctx: RouteContext<"/api/bookings/[id]/files">) => {
  const user = await requireUser();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No file");
  const row = await addFile(user, Number((await ctx.params).id), file);
  return NextResponse.json({ file: row });
});
