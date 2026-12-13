import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { RevealOnScroll } from "@/components/marketing/reveal-on-scroll";
import { SERVGO_BRAND } from "@/lib/brand-config";

const WHATSAPP_URL = SERVGO_BRAND.supportWhatsAppUrl;

const faqs: Array<{ question: string; answer: string }> = [
  {
    question: "What is ServGo?",
    answer:
      "ServGo is a simple business management and POS system built for small and growing food and retail businesses. It helps you take sales, manage orders, keep track of stock and see how your business is doing—all in one place.\n\nAnd you don't have to be at the shop to stay in control. All you need is an internet-connected device. From anywhere, you can monitor your shop in real time - tracking sales, orders, and activity as they happen, without being physically present.\n\nWhen you're ready to sell beyond your physical shop, you can also add an online store, giving your customers another easy way to browse your products and place orders online.\n\nOne system to run your shop, stay in control and grow your business.",
  },
  {
    question: "Why should I choose ServGo instead of another POS?",
    answer:
      "ServGo is built with the needs of Ghanaian businesses in mind. While many POS systems are designed for a broad international market, ServGo focuses on the way businesses here actually operate. You get the essential tools you need to run your business without paying for complicated features you may never use. ServGo is simple to learn, easy to use and affordable, while giving you the information you need to stay in control.",
  },
  {
    question: "Can I still sell if my internet goes off?",
    answer:
      "Yes. ServGo's offline mode allows you to continue taking sales even when your internet connection is down. Once your connection comes back, your sales sync automatically. Your business doesn't have to stop because the internet does.",
  },
  {
    question: "Will my staff find ServGo difficult to use?",
    answer:
      "No. ServGo is designed to be easy to learn and easy to use. No IT background or technical skill required. The system keeps the features and processes straightforward, so staff can quickly understand how to take orders, complete sales and carry out their daily tasks to help your business grow.",
  },
  {
    question: "Can ServGo help me keep track of my orders and payments?",
    answer:
      "Yes. ServGo gives you a clear view of your orders, including dine-in, takeout and delivery orders. You can also see how customers paid (Cash, MoMo, Card), helping you keep better track of your sales and payments. This gives you a clearer picture of what is happening across your business throughout the day.",
  },
  {
    question: "Can ServGo help me keep track of my stock?",
    answer:
      "Yes. ServGo helps you keep track of your stock, see what is selling and get alerts when important items are running low. This helps you avoid unnecessary shortages and reduce waste.",
  },
  {
    question: "Can ServGo help me prove how my business is performing?",
    answer:
      "Yes. The reports in ServGo give you a clear record of your business performance, including sales and other important business information. These reports can help you make better decisions about your business and provide useful records when you need to demonstrate your business activity—for example, when applying for bank loans or government credit.",
  },
  {
    question: "Is ServGo only for restaurants?",
    answer:
      "No. ServGo is built for single-branch food and retail businesses. It can be useful for Fast Food Outlets, Local Eateries, Cafés, Provisions & Grocery Stores, Cold store, Hardware Stores, Boutiques & Beauty Shops, Electronics Stores, Chemist Shops, Household Item Stores and other small businesses that need a simple way to manage sales, orders and stock. Contact us if you have multiple branches and need a reliable alternative.",
  },
  {
    question: "Is ServGo difficult to set up and learn?",
    answer:
      "Not at all. ServGo is designed to get your business up and running quickly. The setup is straightforward, and the system focuses on simple, practical features that your business needs every day. All you need is an internet capable tablet or POS device. Your team can learn the basics quickly, and reliable customer support is available whenever you need help.",
  },
  {
    question: "How do I get started with ServGo?",
    answer:
      "Getting started is simple. You can book a demo to see how ServGo works and discuss what your business needs, or chat with us on WhatsApp to begin setup. Ready to run your business with less stress? Contact us today.",
  },
];

export default function FaqPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F7F9FC] text-[#001F5C]">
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

          <div className="flex items-center gap-3 sm:gap-4">
            <Link
              href="/"
              className="hidden text-sm font-medium text-[#001F5C]/65 transition-colors hover:text-[#0066FF] sm:inline cursor-pointer"
            >
              Home
            </Link>
            <Link href="/demo" className="cursor-pointer">
              <Button
                size="sm"
                className="bg-[#0066FF] font-medium text-white shadow-none transition-colors duration-200 hover:bg-[#0052CC]"
              >
                Book a demo
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden border-b border-[#001F5C]/8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(0,102,255,0.14),transparent_55%)]" />
        <div className="relative mx-auto max-w-3xl px-4 pb-12 pt-14 text-center sm:px-6 sm:pt-20 lg:px-8 lg:pb-16">
          <p className="text-3xl font-bold tracking-tight sm:text-4xl">
            <span className="text-[#001F5C]">Serv</span>
            <span className="text-[#0066FF]">Go</span>
          </p>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">
            Simple answers. Clear choices.
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-base leading-relaxed text-[#001F5C]/65">
            Everything you need to know about setup, sales, stock, offline mode,
            and support.
          </p>
        </div>
      </section>

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <RevealOnScroll>
          <Accordion type="single" collapsible className="w-full">
            {faqs.map((item) => (
              <AccordionItem
                key={item.question}
                value={item.question}
                className="border-[#001F5C]/10"
              >
                <AccordionTrigger className="py-5 text-left text-base font-medium text-[#001F5C] hover:no-underline hover:text-[#0066FF] cursor-pointer sm:text-[17px]">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-relaxed text-[#001F5C]/70 whitespace-pre-line sm:text-[15px] sm:leading-7">
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </RevealOnScroll>

        <RevealOnScroll className="mt-10 text-center">
          <Link
            href="/"
            className="inline-flex items-center text-sm font-medium text-[#0066FF] transition-colors hover:text-[#0052CC] cursor-pointer"
          >
            Back to home
            <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </RevealOnScroll>
      </main>

      <section className="bg-[#001F5C] py-16 text-white md:py-20">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
          <RevealOnScroll>
            <p className="text-3xl font-bold tracking-tight sm:text-4xl">
              Serv<span className="text-[#00D2FF]">Go</span>
            </p>
            <h2 className="mt-4 text-xl font-semibold tracking-tight sm:text-2xl">
              Still have a question?
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-white/65 sm:text-base">
              Book a short demo or chat with us on WhatsApp—we&apos;ll help you
              see if ServGo fits your shop.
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
            href="/"
            className="transition-colors hover:text-[#0066FF] cursor-pointer"
          >
            Home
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
