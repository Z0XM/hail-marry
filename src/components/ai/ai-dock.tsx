"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, History, Loader2, MapPin, MessageSquarePlus, Send, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { NoteBody } from "@/components/trip/note-body";
import { useUI } from "@/components/trip/store";
import { useTripActions } from "@/components/trip/use-trip";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { api } from "@/lib/fetcher";
import { timeAgo } from "@/lib/format";
import type { AiEvent, Proposal } from "@/lib/ai/tools";
import { cn } from "@/lib/utils";

type Msg = {
  role: "user" | "assistant";
  content: string;
  tools?: string[];
  proposals?: (Proposal & { status?: "applied" | "dismissed" })[];
  places?: { title: string; count: number };
  error?: string;
};

type ChatSummary = { id: number; title: string; updatedAt: string };
const titleOf = (msgs: Msg[]) => (msgs.find((m) => m.role === "user")?.content ?? "New chat").replace(/\s+/g, " ").slice(0, 80);

type UsageInfo = { enabled: boolean; configured: boolean; capUsd: number; spentUsd: number; defaultModel: string };

const SUGGESTIONS = ["What's the plan for tomorrow?", "Good lunch stop on the way to Udaipur?", "Any fog risk on the drive to Delhi?", "Where should we refuel?"];

/** The co-pilot: a chat beside the map that can search, suggest stops and propose changes. Logged-in only. */
export function AiDock({ user }: { user: PublicUser }) {
  const open = useUI((s) => s.aiOpen);
  const setOpen = useUI((s) => s.setAiOpen);
  const legacyKey = `hm-ai-${user.id}`; // chats used to live only in this browser
  const chatKey = `hm-ai-chat-${user.id}`;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [chatId, setChatId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const dirty = useRef(false);
  const [model, setModel] = useState<"haiku" | "sonnet" | null>(() => (typeof window === "undefined" ? null : (localStorage.getItem("hm-ai-model") as "haiku" | "sonnet" | null)));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<string | null>(null); // current tool label
  const scroller = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const qc = useQueryClient();
  const actions = useTripActions();
  const setAiPlaces = useUI((s) => s.setAiPlaces);
  const flyTo = useUI((s) => s.flyTo);
  const usage = useQuery({ queryKey: ["ai-usage"], queryFn: () => api<UsageInfo>("/api/ai/usage"), enabled: open, staleTime: 60_000 });
  const effModel = model ?? (usage.data?.defaultModel === "claude-sonnet-5-5" ? "sonnet" : "haiku");

  const chats = useQuery({ queryKey: ["ai-chats"], queryFn: () => api<{ chats: ChatSummary[] }>("/api/ai/chats"), enabled: open, staleTime: 30_000 });

  // First open: reopen the chat this browser last used, else the newest one on the account
  // (so another browser picks up where you left off). Old browser-only chats are uploaded once.
  useEffect(() => {
    if (!open || loaded || !chats.data) return;
    const list = chats.data.chats;
    const remembered = Number(localStorage.getItem(chatKey)) || null;
    const target = list.find((c) => c.id === remembered) ?? list[0];
    const legacy = localStorage.getItem(legacyKey);
    let job: Promise<void>;
    if (target) job = loadChat(target.id);
    else if (legacy && legacy !== "[]") {
      const old = JSON.parse(legacy) as Msg[];
      job = api<{ id: number }>("/api/ai/chats", { method: "POST", json: { title: titleOf(old), messages: old } }).then((r) => {
        setChatId(r.id);
        setMsgs(old);
        qc.invalidateQueries({ queryKey: ["ai-chats"] });
      });
    } else job = Promise.resolve();
    void job.finally(() => {
      localStorage.removeItem(legacyKey);
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loaded, chats.data]);

  // Save after each finished reply / card change.
  useEffect(() => {
    if (busy || !dirty.current || !msgs.length) return;
    dirty.current = false;
    const body = { title: titleOf(msgs), messages: msgs.slice(-200) };
    const save = chatId
      ? api(`/api/ai/chats/${chatId}`, { method: "PUT", json: body })
      : api<{ id: number }>("/api/ai/chats", { method: "POST", json: body }).then((r) => {
          setChatId(r.id);
          localStorage.setItem(chatKey, String(r.id));
        });
    void save.then(() => qc.invalidateQueries({ queryKey: ["ai-chats"] })).catch((e: Error) => toast.error(`Couldn't save the chat: ${e.message}`));
  }, [busy, msgs, chatId, chatKey, qc]);

  async function loadChat(id: number) {
    const c = await api<{ id: number; messages: Msg[] }>(`/api/ai/chats/${id}`);
    setChatId(c.id);
    setMsgs(c.messages);
    localStorage.setItem(chatKey, String(c.id));
  }
  const newChat = () => {
    abort.current?.abort();
    setChatId(null);
    setMsgs([]);
    setShowHistory(false);
    localStorage.removeItem(chatKey);
  };
  const removeChat = async (id: number) => {
    await api(`/api/ai/chats/${id}`, { method: "DELETE" });
    if (id === chatId) newChat();
    qc.invalidateQueries({ queryKey: ["ai-chats"] });
  };
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [msgs, live]);

  const patchLast = (fn: (m: Msg) => Msg) => setMsgs((all) => [...all.slice(0, -1), fn(all.at(-1)!)]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    const history = [...msgs, { role: "user" as const, content: q }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    dirty.current = true;
    setBusy(true);
    let finished = false;
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content.slice(0, 8000) })), model: effModel }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `Error ${res.status}`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const ev = JSON.parse(line.slice(6)) as AiEvent;
          if (ev.type === "text") {
            setLive(null);
            patchLast((m) => ({ ...m, content: m.content + ev.d }));
          } else if (ev.type === "tool") {
            setLive(ev.label);
            patchLast((m) => ({ ...m, tools: [...(m.tools ?? []), ev.label] }));
          } else if (ev.type === "places") {
            setAiPlaces({ title: ev.title, places: ev.places });
            patchLast((m) => ({ ...m, places: { title: ev.title, count: ev.places.length } }));
            if (ev.places.length) flyTo(ev.places.length === 1 ? { lat: ev.places[0].lat, lng: ev.places[0].lng, zoom: 13 } : { fit: ev.places.map((p) => ({ lat: p.lat, lng: p.lng })) });
          } else if (ev.type === "proposal") {
            patchLast((m) => ({ ...m, proposals: [...(m.proposals ?? []), ev.proposal] }));
          } else if (ev.type === "changed") {
            qc.invalidateQueries({ queryKey: ["trip"] });
          } else if (ev.type === "usage") {
            qc.setQueryData<UsageInfo>(["ai-usage"], (u) => (u ? { ...u, spentUsd: ev.spentUsd, capUsd: ev.capUsd } : u));
          } else if (ev.type === "error") {
            patchLast((m) => ({ ...m, error: ev.message }));
          } else if (ev.type === "done") {
            finished = true;
          }
        }
      }
      if (!finished) throw new Error("The connection dropped before the answer finished. Ask again (or say “continue”).");
    } catch (e) {
      if ((e as Error).name !== "AbortError") patchLast((m) => ({ ...m, error: (e as Error).message }));
    } finally {
      setBusy(false);
      setLive(null);
      abort.current = null;
    }
  };

  const apply = async (msgIndex: number, p: Proposal) => {
    try {
      if (p.kind === "plan" || p.kind === "setup") {
        if (p.kind === "plan") await api("/api/trip/plan-batch", { method: "POST", json: p.batch });
        else await api("/api/trip/setup?via=ai", { method: "PUT", json: p.setup });
        qc.invalidateQueries({ queryKey: ["trip"] });
        toast(`Applied: ${p.summary}`, { action: { label: "Undo", onClick: () => actions.undo() } });
      } else await actions.updateStop(p.stopId, p.patch, `Applied: ${p.summary}`);
      dirty.current = true;
      setMsgs((all) => all.map((m, i) => (i === msgIndex ? { ...m, proposals: m.proposals?.map((x) => (x.id === p.id ? { ...x, status: "applied" } : x)) } : m)));
    } catch (e) {
      if (p.kind === "plan" || p.kind === "setup") toast.error((e as Error).message);
    }
  };
  const dismiss = (msgIndex: number, p: Proposal) => {
    dirty.current = true;
    setMsgs((all) => all.map((m, i) => (i === msgIndex ? { ...m, proposals: m.proposals?.map((x) => (x.id === p.id ? { ...x, status: "dismissed" } : x)) } : m)));
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="hud pointer-events-auto absolute bottom-20 right-3 z-20 flex h-12 items-center gap-2 rounded-full px-4 text-sm text-info shadow-[0_0_16px] shadow-info/20 md:bottom-4"
        aria-label="Open the AI co-pilot"
      >
        <Sparkles className="size-4" /> <span className="hidden sm:inline">Co-pilot</span>
      </button>
    );
  }

  const u = usage.data;
  return (
    <div className="hud absolute inset-0 z-40 flex flex-col md:inset-auto md:bottom-4 md:right-3 md:top-[4.25rem] md:w-[24rem]">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Sparkles className="size-4 text-info" />
        <span className="font-mono text-xs font-semibold uppercase tracking-wider">Co-pilot</span>
        <div className="ml-2 flex rounded-md border border-border p-0.5 text-[10px]">
          {(["haiku", "sonnet"] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setModel(m);
                localStorage.setItem("hm-ai-model", m);
              }}
              className={cn("rounded px-1.5 py-0.5 capitalize", effModel === m ? "bg-info/20 text-info" : "text-muted-foreground")}
              title={m === "haiku" ? "Haiku 5.5 — fast and cheap" : "Sonnet 5.5 — smarter, ~20× the cost"}
            >
              {m}
            </button>
          ))}
        </div>
        <button onClick={() => setShowHistory((v) => !v)} className={cn("ml-auto hover:text-foreground", showHistory ? "text-info" : "text-muted-foreground")} title="Earlier chats" aria-label="Earlier chats">
          <History className="size-3.5" />
        </button>
        <button onClick={newChat} className="text-muted-foreground hover:text-foreground" title="New chat" aria-label="New chat">
          <MessageSquarePlus className="size-3.5" />
        </button>
        <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>

      {showHistory && (
        <div className="flex-1 overflow-y-auto p-2">
          <div className="hud-label px-1 pb-1">Your chats</div>
          {!chats.data?.chats.length && <p className="p-3 text-xs text-muted-foreground">No saved chats yet.</p>}
          <ul className="space-y-0.5">
            {chats.data?.chats.map((c) => (
              <li key={c.id} className={cn("group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/40", c.id === chatId && "bg-info/10")}>
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    abort.current?.abort();
                    void loadChat(c.id).then(() => setShowHistory(false));
                  }}
                >
                  <span className="block truncate text-sm">{c.title}</span>
                  <span className="block font-mono text-[10px] text-muted-foreground">{timeAgo(new Date(c.updatedAt))}</span>
                </button>
                <button onClick={() => void removeChat(c.id)} className="text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100" aria-label="Delete chat" title="Delete chat">
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div ref={scroller} className={cn("flex-1 space-y-3 overflow-y-auto p-3", showHistory && "hidden")}>
        {u && !u.configured && <p className="rounded-md bg-warning/10 p-2 text-xs text-warning">AI isn&apos;t configured on the server (ANTHROPIC_API_KEY).</p>}
        {u && u.configured && !u.enabled && <p className="rounded-md bg-warning/10 p-2 text-xs text-warning">The co-pilot is turned off in Admin → Settings.</p>}
        {msgs.length === 0 && (
          <div className="space-y-2 pt-4 text-center">
            <p className="text-xs text-muted-foreground">Ask about the route, places, weather, fuel or the crew. I can suggest stops and propose changes — you approve them.</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} className="rounded-full border border-border px-2.5 py-1 text-[11px] hover:border-info hover:text-info">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="ml-8 rounded-lg bg-primary/15 px-3 py-2 text-sm">
              {m.content}
            </div>
          ) : (
            <div key={i} className="mr-4 space-y-2">
              {!!m.tools?.length && (
                <div className="flex flex-wrap gap-1">
                  {[...new Set(m.tools)].map((t) => (
                    <span key={t} className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {m.content && <NoteBody body={m.content} className="space-y-1 text-sm leading-relaxed" />}
              {busy && i === msgs.length - 1 && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" /> {live ?? "Thinking…"}
                </div>
              )}
              {m.places && m.places.count > 0 && (
                <div className="flex items-center gap-1 text-[11px] text-info">
                  <MapPin className="size-3" /> {m.places.count} on the map: {m.places.title}
                </div>
              )}
              {m.proposals?.map((p) => (
                <div key={p.id} className={cn("rounded-md border p-2 text-xs", p.status ? "border-border opacity-60" : "border-info/50 bg-info/5")}>
                  <div className="font-medium">{p.kind === "plan" ? `Plan: ${p.summary}` : p.kind === "setup" ? `Trip setup: ${p.summary}` : p.summary}</div>
                  {(p.kind === "plan" || p.kind === "setup") && (
                    <>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                        {p.lines.map((l, k) => (
                          <li key={k}>{l}</li>
                        ))}
                      </ul>
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[10px] text-muted-foreground">Resulting timetable</summary>
                        <div className="mt-1 space-y-0.5 font-mono text-[10px] text-muted-foreground">
                          {p.timetable.map((l, k) => (
                            <div key={k} className={cn(l.startsWith("##") && "pt-1 text-foreground")}>
                              {l.replace(/^## /, "")}
                            </div>
                          ))}
                        </div>
                      </details>
                    </>
                  )}
                  {p.impact && <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">{p.impact}</div>}
                  {p.status ? (
                    <div className="mt-1 text-[10px] text-muted-foreground">{p.status === "applied" ? "Applied (undo with Ctrl+Z)" : "Dismissed"}</div>
                  ) : (
                    <div className="mt-1.5 flex gap-1.5">
                      <Button size="xs" onClick={() => apply(i, p)}>
                        <Check /> {p.kind === "plan" || p.kind === "setup" ? "Apply all" : "Apply"}
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => dismiss(i, p)}>
                        Dismiss
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {m.error && <p className="text-xs text-destructive">{m.error}</p>}
            </div>
          ),
        )}
      </div>

      <form
        className="border-t border-border p-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <div className="flex items-end gap-1.5">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            maxLength={2000}
            placeholder="Ask the co-pilot…"
            className="max-h-32 min-h-9 flex-1 resize-none rounded-md border border-input bg-transparent px-2 py-2 text-sm"
          />
          {busy ? (
            <Button type="button" size="icon" variant="outline" onClick={() => abort.current?.abort()} aria-label="Stop">
              <X />
            </Button>
          ) : (
            <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Send">
              <Send />
            </Button>
          )}
        </div>
        {u && (
          <div className="mt-1 flex justify-between px-0.5 font-mono text-[9px] text-muted-foreground">
            <span>{effModel === "haiku" ? "Haiku 5.5" : "Sonnet 5.5"} · medium effort</span>
            <span>
              today US$ {u.spentUsd.toFixed(3)} / {u.capUsd.toFixed(2)}
            </span>
          </div>
        )}
      </form>
    </div>
  );
}

/** Clears AI markers when asked; used from the map legend. */
export function useClearAiPlaces() {
  const set = useUI((s) => s.setAiPlaces);
  return () => {
    set(null);
    toast("Cleared AI markers");
  };
}
