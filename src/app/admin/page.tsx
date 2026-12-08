import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/shell/logo";
import { getCurrentUser } from "@/lib/auth/session";
import { CrewPanel } from "./crew-panel";
import { AiPanel, LivePanel, RegionPanel, TimingPanel, UsagePanel } from "./settings-panel";
import { UsersPanel } from "./users-panel";

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/");
  return (
    <main className="grid-bg h-full overflow-y-auto">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-border bg-background/80 px-4 backdrop-blur">
        <div className="flex items-center gap-4">
          <Link href="/" className="text-muted-foreground hover:text-foreground" aria-label="Back to map">
            <ArrowLeft className="size-4" />
          </Link>
          <Logo />
        </div>
        <span className="hud-label">admin console</span>
      </header>
      <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
        <UsersPanel currentUserId={user.id} />
        <CrewPanel />
        <TimingPanel />
        <LivePanel />
        <AiPanel />
        <RegionPanel />
        <UsagePanel />
      </div>
    </main>
  );
}
