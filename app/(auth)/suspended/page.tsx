import { redirect } from "next/navigation";
import { PauseCircle } from "lucide-react";
import { resolveSessionAccess } from "@/lib/permissions/load-session-access";
import { SignOutButton } from "@/components/platform/sign-out-button";

export const metadata = {
  title: "Account suspended",
};

export const dynamic = "force-dynamic";

export default async function SuspendedPage() {
  const result = await resolveSessionAccess();
  if (result.kind === "unauthenticated") redirect("/login");
  if (result.kind === "platform") redirect("/platform");
  if (result.kind === "onboarding") redirect("/onboarding");
  if (result.kind === "ready") redirect("/dashboard");

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center shadow-sm">
        <PauseCircle className="mx-auto h-12 w-12 text-amber-500" aria-hidden />
        <h1 className="text-xl font-semibold">{result.organizationName} is suspended</h1>
        <p className="text-sm text-muted-foreground">
          {result.reason || "Access to this account has been paused."} Please contact ServGo support to
          restore access.
        </p>
        <SignOutButton />
      </div>
    </div>
  );
}
