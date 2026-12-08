"use client";

import { useQuery } from "@tanstack/react-query";
import { AdvancedMarker, Polyline } from "@vis.gl/react-google-maps";
import { useUI } from "@/components/trip/store";
import { api } from "@/lib/fetcher";
import type { LiveMember } from "@/lib/live/types";
import { cn } from "@/lib/utils";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export function LiveMarkers({ members }: { members: LiveMember[] }) {
  const select = useUI((s) => s.select);
  const selection = useUI((s) => s.selection);
  return (
    <>
      {members
        .filter((m) => m.lat != null && m.lng != null)
        .map((m) => {
          const stale = m.status === "offline";
          const driving = m.status === "driving";
          const selected = selection?.kind === "member" && selection.userId === m.userId;
          return (
            <AdvancedMarker key={m.userId} position={{ lat: m.lat!, lng: m.lng! }} zIndex={selected ? 1000 : 900} onClick={() => select({ kind: "member", userId: m.userId })}>
              <div className={cn("relative flex items-center justify-center", stale && "opacity-50")}>
                {m.fuzzed && <div className="absolute size-16 rounded-full border border-dashed" style={{ borderColor: m.color, background: `${m.color}14` }} />}
                {driving && <div className="absolute size-9 animate-ping rounded-full" style={{ background: `${m.color}55` }} />}
                {driving && m.heading != null && (
                  <div className="absolute size-12" style={{ transform: `rotate(${m.heading}deg)` }}>
                    <div className="mx-auto h-0 w-0 border-x-[6px] border-b-[9px] border-x-transparent" style={{ borderBottomColor: m.color }} />
                  </div>
                )}
                <div
                  className={cn("relative flex size-8 items-center justify-center rounded-full border-2 font-mono text-[11px] font-bold text-background shadow-lg", selected && "ring-2 ring-white")}
                  style={{ background: m.color, borderColor: "#0a0a0a", boxShadow: `0 0 14px ${m.color}aa` }}
                  title={m.name}
                >
                  {initials(m.name)}
                </div>
              </div>
            </AdvancedMarker>
          );
        })}
    </>
  );
}

/** Recent driven path of the selected member. */
export function TrailLayer() {
  const userId = useUI((s) => s.trailUserId);
  const live = useUI((s) => s.live);
  const color = live?.members.find((m) => m.userId === userId)?.color ?? "#ffffff";
  const { data } = useQuery({
    queryKey: ["trail", userId],
    queryFn: () => api<{ points: { lat: number; lng: number; at: number }[] }>(`/api/live/track?userId=${userId}&hours=24`),
    enabled: userId != null,
    refetchInterval: 60_000,
  });
  if (!userId || !data?.points.length) return null;
  return <Polyline path={data.points} strokeColor={color} strokeOpacity={0.9} strokeWeight={3} zIndex={20} />;
}
