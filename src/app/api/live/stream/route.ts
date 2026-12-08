import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { snapshot, subscribe } from "@/lib/live/hub";

export const dynamic = "force-dynamic";

/** Server-sent events: a full snapshot on connect, on every change, and every 60 s (for offline status). */
export async function GET(req: NextRequest) {
  const viewer = await getCurrentUser();
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = async () => {
        if (closed) return;
        try {
          const snap = await snapshot(viewer);
          if (!closed) controller.enqueue(enc.encode(`data: ${JSON.stringify(snap)}\n\n`));
        } catch {
          // keep the connection; next tick retries
        }
      };
      const unsubscribe = subscribe(send);
      const refresh = setInterval(send, 60_000);
      const ping = setInterval(() => !closed && controller.enqueue(enc.encode(`: ping\n\n`)), 20_000);
      cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(refresh);
        clearInterval(ping);
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", cleanup);
      controller.enqueue(enc.encode(`retry: 5000\n\n`));
      void send();
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
