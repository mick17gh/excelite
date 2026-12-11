import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, Plus, ShieldCheck } from "lucide-react";
import { getRequestSession } from "@/lib/permissions/require";
import { getPlatformActor } from "@/lib/tenant/platform-auth";
import { SignOutButton } from "@/components/platform/sign-out-button";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Platform console",
};

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const actor = await getPlatformActor();
  if (!actor) {
    const session = await getRequestSession();
    redirect(session?.user ? "/dashboard" : "/login");
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-30 border-b bg-[#001F5C] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/platform" className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-5 w-5" aria-hidden />
            ServGo Platform
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <Link href="/platform" className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/10">
              <Building2 className="h-4 w-4" aria-hidden />
              Organizations
            </Link>
            <Link
              href="/platform/orgs/new"
              className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/10"
            >
              <Plus className="h-4 w-4" aria-hidden />
              New organization
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-white/80 sm:inline">{actor.email}</span>
            <SignOutButton className="h-8 border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white" />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl p-4 md:p-6">{children}</main>
    </div>
  );
}
