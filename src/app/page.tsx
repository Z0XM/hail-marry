import { AppShell } from "@/components/shell/app-shell";
import { getCurrentUser, publicUser } from "@/lib/auth/session";
import { env } from "@/lib/env";

export default async function Home() {
  const user = await getCurrentUser();
  return (
    <AppShell
      user={user ? publicUser(user) : null}
      maps={{ apiKey: env.GOOGLE_MAPS_BROWSER_KEY ?? null, mapId: env.GOOGLE_MAP_ID ?? null }}
    />
  );
}
