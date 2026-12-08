import { redirect } from "next/navigation";
import { Logo } from "@/components/shell/logo";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <main className="grid-bg grid h-full place-items-center p-4">
      <div className="hud w-full max-w-sm p-6">
        <div className="mb-6 flex items-center justify-between">
          <Logo />
          <span className="hud-label">crew access</span>
        </div>
        <LoginForm />
        <p className="mt-6 text-xs text-muted-foreground">
          Anyone can watch the trip without logging in. Crew accounts can edit the plan, share
          their location and use the AI co-pilot.
        </p>
      </div>
    </main>
  );
}
