import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { deleteStop, toStopDTO, updateStop } from "@/lib/trip/service";

const patch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  kind: z.enum(["visit", "hotel", "meal", "fuel", "rest", "custom"]).optional(),
  priority: z.enum(["primary", "secondary"]).optional(),
  enabled: z.boolean().optional(),
  dwellMin: z.number().int().min(0).max(4320).optional(),
  notes: z.string().max(2000).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  website: z.url({ protocol: /^https?$/ }).max(500).nullable().optional(),
  overnight: z.boolean().optional(),
  costPerPerson: z.number().min(0).max(1_000_000).nullable().optional(),
  segment: z.number().int().min(0).nullable().optional(),
  journeyId: z.number().int().optional(),
  state: z.enum(["suggested", "accepted"]).optional(),
  fixedDepartAt: z.iso.datetime({ offset: true }).nullable().optional(),
});

const idOf = async (ctx: RouteContext<"/api/trip/stops/[id]">) => Number((await ctx.params).id);

export const PATCH = handler(async (req: NextRequest, ctx: RouteContext<"/api/trip/stops/[id]">) => {
  const user = await requireUser();
  const { fixedDepartAt, ...rest } = patch.parse(await req.json());
  const stop = await updateStop(user, await idOf(ctx), {
    ...rest,
    ...(fixedDepartAt !== undefined ? { fixedDepartAt: fixedDepartAt ? new Date(fixedDepartAt) : null } : {}),
  });
  return NextResponse.json({ stop: toStopDTO(stop) });
});

export const DELETE = handler(async (_req: NextRequest, ctx: RouteContext<"/api/trip/stops/[id]">) => {
  const user = await requireUser();
  await deleteStop(user, await idOf(ctx));
  return NextResponse.json({ ok: true });
});
