"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn, LogOut, Shield } from "lucide-react";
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

export function UserMenu({ user }: { user: PublicUser | null }) {
  const router = useRouter();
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
            {user.name}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-mono text-xs">@{user.username}</DropdownMenuLabel>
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
            router.refresh();
          }}
        >
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
