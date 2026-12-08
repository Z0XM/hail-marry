"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/fetcher";

export function LoginForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await api("/api/auth/login", {
        method: "POST",
        json: { username: form.get("username"), password: form.get("password") },
      });
      router.replace("/");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="username" className="hud-label">Username</Label>
        <Input id="username" name="username" autoComplete="username" autoCapitalize="none" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password" className="hud-label">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" placeholder="e.g. swift-camel-42" required />
      </div>
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Checking…" : "Log in"}
      </Button>
    </form>
  );
}
