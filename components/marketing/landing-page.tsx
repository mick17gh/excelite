import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SERVGO_BRAND } from "@/lib/brand-config";
import { RevealOnScroll } from "@/components/marketing/reveal-on-scroll";
import { ProductPreview } from "@/components/marketing/product-preview";
import { LandingFaq } from "@/components/marketing/landing-faq";
import {
  ArrowRight,
  BarChart3,
  Package,
  Store,
  WifiOff,
} from "lucide-react";

const WHATSAPP_URL = SERVGO_BRAND.supportWhatsAppUrl;

const capabilities = [
  {
    title: "Sell at the counter",
    description:
      "Take retail or food orders fast—even when the internet drops.",
    icon: WifiOff,
  },
  {
    title: "Sell online too",
    description:
      "Share your storefront link so customers order from their phone.",
    icon: Store,
  },
  {
    title: "Know your sales",
    description: "See counter and online sales together on one dashboard.",
    icon: BarChart3,
  },
  {
    title: "Keep track of stock",
    description: "Know what you have, what's moving, and what to restock.",
    icon: Package,
  },
];

const steps = [
  {
    step: "01",
    title: "Sign up",
    description: "Create your account, add the business, and invite your team.",
  },
  {
    step: "02",
    title: "Add products & stock",
    description: "Enter products, prices, and starting quantities in minutes.",
  },
  {
    step: "03",
    title: "Start selling",
    description:
      "Open the POS, share your online store, and watch sales update live.",
  },
];

export function MarketingLandingPage() {
  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#001F5C] overflow-x-hidden">
      <header className="sticky top-0 z-50 w-full border-b border-[#001F5C]/8 bg-[#F7F9FC]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5 cursor-pointer">
            <Image
              src={SERVGO_BRAND.logo}
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 object-contain"
              priority
            />
            <span className="text-lg font-bold tracking-tight">
              <span className="text-[#001F5C]">Serv</span>
              <span className="text-[#0066FF]">Go</span>
            </span>
          </Link>

          <div className="hidden items-center gap-8 md:flex">
            <Link
              href="#capabilities"
              className="text-sm font-medium text-[#001F5C]/65 transition-colors duration-200 hover:text-[#0066FF] cursor-pointer"
            >
              Learn more
            </Link>
            <Link
              href="#how-it-works"
              className="text-sm font-medium text-[#001F5C]/65 transition-colors duration-200 hover:text-[#0066FF] cursor-pointer"
            >
              How it works
            </Link>
            <Link
              href="#faq"
              className="text-sm font-medium text-[#001F5C]/65 transition-colors duration-200 hover:text-[#0066FF] cursor-pointer"
            >
              FAQ
            </Link>
          </div>

          <Link href="/demo" className="cursor-pointer">
            <Button
              size="sm"
              className="bg-[#0066FF] font-medium text-white shadow-none transition-colors duration-200 hover:bg-[#0052CC]"
            >
              Book a demo
            </Button>
          </Link>
        </div>
      </header>

      {/* Hero — brand, one headline, one line, CTAs; product plane follows edge-to-edge */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_90%_55%_at_50%_-5%,rgba(0,102,255,0.14),transparent_55%),linear-gradient(180deg,#F7F9FC_0%,#EEF3FB_55%,#0A1628_100%)]" />

        <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-14 sm:px-6 sm:pt-20 lg:px-8 lg:pb-12 lg:pt-24">
          <div className="mx-auto max-w-3xl text-center">
            <p className="opacity-0 animate-servgo-fade-up mb-5 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
              <span className="text-[#001F5C]">Serv</span>
              <span className="text-[#0066FF]">Go</span>
            </p>

            <h1 className="opacity-0 animate-servgo-fade-up animation-delay-100 text-2xl font-semibold tracking-tight text-[#001F5C] sm:text-3xl lg:text-4xl lg:leading-tight">
              Run your business. Know your numbers.
            </h1>

            <p className="opacity-0 animate-servgo-fade-up animation-delay-200 mx-auto mt-4 max-w-xl text-base leading-relaxed text-[#001F5C]/65 sm:text-lg">
              Sell at the counter or online, track stock, and see live sales—one
              system for growing shops.
            </p>

            <div className="opacity-0 animate-servgo-fade-up animation-delay-300 mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Button
                size="lg"
                className="h-12 bg-[#0066FF] px-7 font-medium text-white shadow-none transition-colors duration-200 hover:bg-[#0052CC] cursor-pointer"
                asChild
              >
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Chat on WhatsApp
                  <ArrowRight className="ml-1 h-4 w-4" />
                </a>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="h-12 border-[#001F5C]/15 bg-white/70 px-7 font-medium text-[#001F5C] transition-colors duration-200 hover:bg-white cursor-pointer"
                asChild
              >
                <Link href="/demo">Book a demo</Link>
              </Button>
            </div>
          </div>
        </div>

        <div className="opacity-0 animate-servgo-fade-up animation-delay-400 relative">
          <ProductPreview />
        </div>
      </section>

      {/* Capabilities — one job, no glass cards */}
      <section
        id="capabilities"
        className="scroll-mt-20 border-b border-[#001F5C]/8 bg-white py-16 md:py-24"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <RevealOnScroll className="mx-auto mb-12 max-w-2xl text-center md:mb-16">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Everything you need. Nothing you don&apos;t.
            </h2>
            <p className="mt-3 text-[#001F5C]/65 leading-relaxed">
              Running a shop is already hard. ServGo gives you the tools for
              day-to-day work—without features you will never use.
            </p>
          </RevealOnScroll>

          <div className="grid gap-x-10 gap-y-10 sm:grid-cols-2">
            {capabilities.map((item, i) => (
              <RevealOnScroll key={item.title} delay={i * 70}>
                <div className="flex gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0066FF]/10">
                    <item.icon className="h-5 w-5 text-[#0066FF]" aria-hidden />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold tracking-tight">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#001F5C]/65">
                      {item.description}
                    </p>
                  </div>
                </div>
              </RevealOnScroll>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="scroll-mt-20 bg-[#F7F9FC] py-16 md:py-24"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <RevealOnScroll className="mb-12 text-center md:mb-16">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Easy to set up and use
            </h2>
            <p className="mt-3 text-[#001F5C]/65">
              Three steps from sign-up to your first sale.
            </p>
          </RevealOnScroll>

          <ol className="grid gap-8 md:grid-cols-3 md:gap-6">
            {steps.map((item, i) => (
              <RevealOnScroll key={item.step} delay={i * 90}>
                <li className="relative">
                  {i < steps.length - 1 ? (
                    <div
                      className="pointer-events-none absolute left-[calc(50%+2rem)] top-5 hidden h-px w-[calc(100%-1rem)] bg-[#001F5C]/12 md:block"
                      aria-hidden
                    />
                  ) : null}
                  <p className="font-mono text-sm font-semibold tracking-widest text-[#0066FF]">
                    {item.step}
                  </p>
                  <h3 className="mt-3 text-lg font-semibold tracking-tight">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#001F5C]/65">
                    {item.description}
                  </p>
                </li>
              </RevealOnScroll>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ */}
      <section
        id="faq"
        className="scroll-mt-20 border-y border-[#001F5C]/8 bg-white py-16 md:py-20"
      >
        <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
          <RevealOnScroll className="mb-8 text-center">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Simple answers
            </h2>
            <p className="mt-3 text-[#001F5C]/65">
              Quick answers for owners considering ServGo.
            </p>
          </RevealOnScroll>

          <RevealOnScroll>
            <LandingFaq />
          </RevealOnScroll>

          <RevealOnScroll className="mt-8 text-center">
            <Link
              href="/faq"
              className="inline-flex items-center text-sm font-medium text-[#0066FF] transition-colors hover:text-[#0052CC] cursor-pointer"
            >
              View all FAQs
              <ArrowRight className="ml-1 h-4 w-4" />
            </Link>
          </RevealOnScroll>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="bg-[#001F5C] py-16 text-white md:py-20">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
          <RevealOnScroll>
            <p className="text-3xl font-bold tracking-tight sm:text-4xl">
              Serv<span className="text-[#00D2FF]">Go</span>
            </p>
            <h2 className="mt-4 text-xl font-semibold tracking-tight sm:text-2xl">
              Grow with a system built for your shop
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-white/65 sm:text-base">
              Make more from every sale, reduce waste, and stay in control—from
              the counter or anywhere.
            </p>
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link href="/demo" className="cursor-pointer">
                <Button
                  size="lg"
                  className="h-12 w-full bg-[#0066FF] px-7 font-medium text-white shadow-none transition-colors hover:bg-[#0052CC] sm:w-auto"
                >
                  Book a demo
                  <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </Link>
              <Button
                size="lg"
                className="h-12 bg-white px-7 font-medium text-[#001F5C] shadow-none transition-colors hover:bg-white/90 cursor-pointer"
                asChild
              >
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  Chat on WhatsApp
                </a>
              </Button>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      <footer className="border-t border-[#001F5C]/8 bg-white py-8 text-center text-sm text-[#001F5C]/45">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-6 gap-y-2 px-4">
          <Link
            href="#faq"
            className="transition-colors hover:text-[#0066FF] cursor-pointer"
          >
            FAQ
          </Link>
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-[#0066FF] cursor-pointer"
          >
            Contact
          </a>
          <span>© {new Date().getFullYear()} ServGo</span>
        </div>
      </footer>
    </div>
  );
}
