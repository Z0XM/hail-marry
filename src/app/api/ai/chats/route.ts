import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { createChat, listChats } from "@/lib/ai/chats";

const chatBody = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  messages: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
});

/** My co-pilot chats, newest first. */
export const GET = handler(async () => {
  const user = await requireUser();
  return NextResponse.json({ chats: await listChats(user.id) });
});

/** Start a chat. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const b = chatBody.parse(await req.json());
  const id = await createChat(user.id, b.title ?? "New chat", b.messages ?? []);
  return NextResponse.json({ id });
});
