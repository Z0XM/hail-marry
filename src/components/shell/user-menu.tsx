"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { EyeOff, LocateFixed, LocateOff, LogIn, LogOut, Pause, Shield, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getDeviceChoice, setDeviceChoice } from "@/components/live/location-sharer";
import { useUI } from "@/components/trip/store";
import { timeAgo } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PublicUser } from "@/lib/auth/session";
import { api } from "@/lib/fetcher";

const SHARER_TEXT: Record<string, string> = {
  on: "Sending from this device",
  starting: "Starting…",
  off: "Not sending from this device",
  ask: "Not sending from this device",
  denied: "Location permission blocked",
  unavailable: "No GPS in this browser",
  paused: "Paused for everyone",
};

export function UserMenu({ user }: { user: PublicUser | null }) {
  const router = useRouter();
  const sharer = useUI((s) => s.sharer);
  const setMode = async (sharing: "on" | "paused" | "fuzzed") => {
    try {
      await api("/api/me", { method: "PATCH", json: { sharing } });
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  if (!user) {
    return (
      <Button size="sm" variant="outline" render={<Link href="/login" />}>
        <LogIn /> Crew login
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" variant="outline" className="gap-2">
            <span className="size-2 rounded-full" style={{ background: user.color }} />
            <span className="hidden max-w-28 truncate sm:inline">{user.name}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-mono text-xs">@{user.username}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
            Live location · {SHARER_TEXT[sharer.state]}
            {sharer.state === "on" && sharer.lastSentAt ? ` (${timeAgo(new Date(sharer.lastSentAt))})` : ""}
          </DropdownMenuLabel>
          {user.sharing !== "paused" &&
            (getDeviceChoice(user.id) === "on" ? (
              <DropdownMenuItem onClick={() => setDeviceChoice(user.id, "off")}>
                <LocateOff /> Stop sending from this device
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => setDeviceChoice(user.id, "on")}>
                <LocateFixed /> Share from this device
              </DropdownMenuItem>
            ))}
          {user.sharing === "paused" ? (
            <DropdownMenuItem onClick={() => setMode("on")}>
              <LocateFixed /> Resume sharing
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setMode("paused")}>
              <Pause /> Pause (hide me from everyone)
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setMode(user.sharing === "fuzzed" ? "on" : "fuzzed")}>
            <EyeOff /> {user.sharing === "fuzzed" ? "Show exact spot to public" : "Blur my spot for public visitors"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={async () => {
              if (!window.confirm("Delete your stored location history? This can't be undone.")) return;
              await api("/api/live/location", { method: "DELETE" }).then(
                () => toast("Location history deleted"),
                (e: Error) => toast.error(e.message),
              );
            }}
          >
            <Trash2 /> Delete my location history
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {user.role === "admin" && (
          <DropdownMenuItem render={<Link href="/admin" />}>
            <Shield /> Admin console
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST" });
            // The offline copy of the trip holds crew-only data.
            if ("caches" in window) for (const k of await caches.keys()) if (k.includes("-data")) await caches.delete(k);
            router.refresh();
          }}
        >
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
