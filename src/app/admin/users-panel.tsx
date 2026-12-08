"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Plus, Trash2, UserX, UserCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/fetcher";
import type { PublicUser } from "@/lib/auth/session";
import { timeAgo } from "@/lib/format";

type Users = { users: PublicUser[] };
type WithPassword = { user: PublicUser; password?: string };

export function UsersPanel({ currentUserId }: { currentUserId: number }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["users"], queryFn: () => api<Users>("/api/admin/users") });
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ name: string; username: string; password: string } | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] });

  const create = useMutation({
    mutationFn: (body: { name: string; username: string }) =>
      api<WithPassword>("/api/admin/users", { method: "POST", json: body }),
    onSuccess: (r) => {
      setCreating(false);
      setRevealed({ name: r.user.name, username: r.user.username, password: r.password! });
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: number; disabled?: boolean; resetPassword?: boolean }) =>
      api<WithPassword>(`/api/admin/users/${id}`, { method: "PATCH", json: body }),
    onSuccess: (r) => {
      if (r.password) setRevealed({ name: r.user.name, username: r.user.username, password: r.password });
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api(`/api/admin/users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Account deleted");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <section className="hud p-0">
      <div className="flex items-center justify-between border-b border-border p-4">
        <div>
          <h2 className="font-mono text-sm font-semibold tracking-wider">CREW ACCOUNTS</h2>
          <p className="text-xs text-muted-foreground">
            Crew can edit the trip, share location and use the AI. Passwords are shown once.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> Add crew
        </Button>
      </div>

      <ul className="divide-y divide-border">
        {isLoading && <li className="p-4 text-sm text-muted-foreground">Loading…</li>}
        {data?.users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
            <span className="size-3 rounded-full" style={{ background: u.color, boxShadow: `0 0 10px ${u.color}` }} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">{u.name}</span>
                <span className="font-mono text-xs text-muted-foreground">@{u.username}</span>
                {u.role === "admin" && <Badge variant="outline" className="border-primary/50 text-primary">admin</Badge>}
                {u.disabled && <Badge variant="destructive">disabled</Badge>}
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                last seen {u.lastSeenAt ? timeAgo(new Date(u.lastSeenAt)) : "never"}
              </div>
            </div>
            {u.username !== "admin" && (
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => update.mutate({ id: u.id, resetPassword: true })}
                  title="Generate a new password"
                >
                  <KeyRound /> Reset
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => update.mutate({ id: u.id, disabled: !u.disabled })}
                  title={u.disabled ? "Enable" : "Disable"}
                >
                  {u.disabled ? <UserCheck /> : <UserX />}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={u.id === currentUserId}
                  onClick={() => {
                    if (confirm(`Delete ${u.name}'s account? Their location history goes too.`)) remove.mutate(u.id);
                  }}
                  title="Delete"
                >
                  <Trash2 className="text-destructive" />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              create.mutate({ name: String(f.get("name")), username: String(f.get("username")) });
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Add crew member</DialogTitle>
              <DialogDescription>A readable password is generated for them.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="name" className="hud-label">Display name</Label>
              <Input id="name" name="name" required maxLength={40} placeholder="Rohan" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-username" className="hud-label">Username</Label>
              <Input id="new-username" name="username" required pattern="[A-Za-z0-9_.\-]{2,24}" autoCapitalize="none" placeholder="rohan" />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={create.isPending}>Create account</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revealed} onOpenChange={(o) => !o && setRevealed(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Login for {revealed?.name}</DialogTitle>
            <DialogDescription>Send this to them now. It won’t be shown again.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-4 font-mono text-sm">
            <div><span className="text-muted-foreground">site </span> trip.z0xm.com</div>
            <div><span className="text-muted-foreground">user </span> {revealed?.username}</div>
            <div><span className="text-muted-foreground">pass </span> <span className="text-primary">{revealed?.password}</span></div>
          </div>
          <DialogFooter>
            <Button
              onClick={() => {
                if (!revealed) return;
                navigator.clipboard.writeText(
                  `Trip Control — https://trip.z0xm.com\nuser: ${revealed.username}\npass: ${revealed.password}`,
                );
                toast.success("Copied");
              }}
            >
              <Copy /> Copy login
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
