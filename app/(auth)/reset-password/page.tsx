import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import Link from "next/link";
import Image from "next/image";
import { SERVGO_BRAND } from "@/lib/brand-config";

export const metadata = {
  title: "Reset Password",
  description: `Create a new password for your ${SERVGO_BRAND.name} account`,
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const isInvite = (await searchParams).invite === "1";

  return (
    <div className="relative min-h-screen flex items-center justify-center p-6 md:p-8 overflow-hidden servgo-hero-bg">
      <div className="servgo-orb servgo-orb-blue w-[320px] h-[320px] -top-20 -right-20 animate-servgo-pulse-ring opacity-60" />
      <div className="servgo-orb servgo-orb-blue w-[200px] h-[200px] bottom-12 left-[-40px] animate-servgo-float-slow opacity-40" />

      <div className="w-full max-w-md space-y-6 relative z-10">
        <div className="flex items-center justify-center gap-2">
          <Image
            src={SERVGO_BRAND.logo}
            alt={`${SERVGO_BRAND.name} logo`}
            width={40}
            height={40}
            className="rounded-lg shadow-md"
          />
          <span className="text-2xl font-bold text-[#001F5C]">{SERVGO_BRAND.shortName}</span>
        </div>

        <div className="text-center">
          <h2 className="text-2xl font-bold tracking-tight text-[#001F5C]">
            {isInvite ? `Welcome to ${SERVGO_BRAND.name}` : "Reset your password"}
          </h2>
          <p className="text-[#001F5C]/60 mt-2">
            {isInvite ? "Set a password to finish setting up your account" : "Enter your new password below"}
          </p>
        </div>

        <div className="p-6 md:p-8 rounded-2xl servgo-glass border border-white/60 shadow-lg">
          <Suspense
            fallback={<div className="h-32 flex items-center justify-center">Loading...</div>}
          >
            <ResetPasswordForm />
          </Suspense>
        </div>

        <p className="text-center text-sm text-[#001F5C]/60">
          {isInvite ? "Already set your password?" : "Remember your password?"}{" "}
          <Link href="/login" className="text-[#0052CC] hover:underline font-medium">
            Back to login
          </Link>
        </p>
      </div>
    </div>
  );
}
