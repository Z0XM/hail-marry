"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Smartphone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/fetcher";
import type { PublicUser } from "@/lib/auth/session";

const PLAY = "https://play.google.com/store/apps/details?id=org.owntracks.android";

/** OwnTracks settings for this person, as the app's one-tap import link. */
function configLink(url: string, username: string, token: string, name: string) {
  const tid = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const cfg = {
    _type: "configuration",
    mode: 3, // HTTP
    url,
    auth: true,
    username,
    password: token,
    deviceId: "phone",
    tid: tid || "HM",
    monitoring: 2, // "move" mode: frequent updates while travelling
    moveModeLocatorInterval: 30,
    locatorDisplacement: 100,
    locatorInterval: 120,
    pubExtendedData: true,
  };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(cfg))));
  return `owntracks:///config?inline=${encodeURIComponent(b64)}`;
}

/** Live tab card: set up always-on tracking from the phone via the free OwnTracks app. */
export function BackgroundTracking({ user }: { user: PublicUser }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["tracking"], queryFn: () => api<{ enabled: boolean; username: string }>("/api/me/tracking") });
  const [fresh, setFresh] = useState<{ token: string; username: string } | null>(null);
  const [open, setOpen] = useState(false);
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/api/live/owntracks`;

  const create = async () => {
    try {
      const r = await api<{ token: string; username: string }>("/api/me/tracking", { method: "POST" });
      setFresh(r);
      setOpen(true);
      qc.invalidateQueries({ queryKey: ["tracking"] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const revoke = async () => {
    await api("/api/me/tracking", { method: "DELETE" });
    setFresh(null);
    qc.invalidateQueries({ queryKey: ["tracking"] });
    toast("Background tracking turned off. The phone app can't send locations any more.");
  };
  const copy = (v: string, what: string) => void navigator.clipboard.writeText(v).then(() => toast(`${what} copied`));

  return (
    <div className="mb-2 rounded-md border border-border p-2 text-xs">
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen((o) => !o)}>
        <Smartphone className="size-4 shrink-0 text-primary" />
        <span className="flex-1">
          <span className="block font-medium">Always-on tracking (Android)</span>
          <span className="block text-muted-foreground">
            {data?.enabled ? "Set up: your phone sends your location even when this site is closed." : "Keep sending your location when the browser is closed."}
          </span>
        </span>
        <span className="text-muted-foreground">{open ? "▴" : "▾"}</span>
      </button>

      {open && (
        <div className="mt-2 space-y-2 border-t border-border pt-2">
          {!fresh && (
            <>
              <p className="text-muted-foreground">
                Uses <b>OwnTracks</b>, a free, open-source tracking app. It sends your position only to this site. Do this on the phone you&apos;ll carry.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" onClick={() => void create()}>
                  {data?.enabled ? "New setup link" : "Set up this phone"}
                </Button>
                {data?.enabled && (
                  <Button size="sm" variant="outline" onClick={() => void revoke()}>
                    Turn off
                  </Button>
                )}
              </div>
              {data?.enabled && <p className="text-[11px] text-muted-foreground">A new setup link stops the old phone setup working.</p>}
            </>
          )}

          {fresh && (
            <ol className="list-decimal space-y-2 pl-4">
              <li>
                Install{" "}
                <a href={PLAY} target="_blank" rel="noreferrer" className="text-primary underline">
                  OwnTracks from the Play Store
                </a>{" "}
                and open it once.
              </li>
              <li>
                Come back here and tap{" "}
                <a href={configLink(url, fresh.username, fresh.token, user.name)} className="font-medium text-primary underline">
                  Open my settings in OwnTracks
                </a>
                , then <b>Import</b>.
              </li>
              <li>
                When asked, allow location <b>&quot;All the time&quot;</b>, and in Android settings set OwnTracks&apos; battery use to <b>Unrestricted</b>. Otherwise the phone stops it in the background.
              </li>
              <li>Check the Live tab: you should show as Live within a minute or two (tap the upload icon in OwnTracks to send now).</li>
            </ol>
          )}

          {fresh && (
            <details className="rounded border border-border/60 p-1.5">
              <summary className="cursor-pointer text-muted-foreground">Set it up by hand instead</summary>
              <div className="mt-1.5 space-y-1 font-mono text-[11px]">
                <div>OwnTracks → Preferences → Connection → Mode: HTTP</div>
                {[
                  ["URL", url],
                  ["Username", fresh.username],
                  ["Password", fresh.token],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center gap-1">
                    <span className="w-16 shrink-0 text-muted-foreground">{k}</span>
                    <span className="min-w-0 flex-1 truncate">{v}</span>
                    <button onClick={() => copy(v, k)} aria-label={`Copy ${k}`} className="text-muted-foreground hover:text-foreground">
                      <Copy className="size-3" />
                    </button>
                  </div>
                ))}
                <div className="text-muted-foreground">Monitoring mode: Move (while travelling) or Significant (saves battery).</div>
              </div>
            </details>
          )}
          {fresh && (
            <p className="text-[11px] text-warning">This link is shown once and works like a password for your location. Don&apos;t forward it.</p>
          )}
        </div>
      )}
    </div>
  );
}
