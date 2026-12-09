import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { deleteChat, getChat, saveChat } from "@/lib/ai/chats";

const body = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  messages: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
});

export const GET = handler(async (_req: NextRequest, ctx: RouteContext<"/api/ai/chats/[id]">) => {
  const user = await requireUser();
  return NextResponse.json(await getChat(user.id, Number((await ctx.params).id)));
});

/** Save the chat (whole message list, as the dock shows it). */
export const PUT = handler(async (req: NextRequest, ctx: RouteContext<"/api/ai/chats/[id]">) => {
  const user = await requireUser();
  const b = body.parse(await req.json());
  if (JSON.stringify(b.messages ?? []).length > 900_000) return NextResponse.json({ error: "Chat too long — start a new one" }, { status: 413 });
  await saveChat(user.id, Number((await ctx.params).id), b);
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (_req: NextRequest, ctx: RouteContext<"/api/ai/chats/[id]">) => {
  const user = await requireUser();
  await deleteChat(user.id, Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
