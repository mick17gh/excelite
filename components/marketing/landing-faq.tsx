"use client";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const faqs = [
  {
    question: "What is ServGo?",
    answer:
      "ServGo is a simple POS and business system for food and retail shops. Take sales, manage orders, track stock, and see how the business is doing—from the counter or anywhere with an internet connection. Add an online store when you're ready to sell beyond the shop.",
  },
  {
    question: "Can I still sell if my internet goes off?",
    answer:
      "Yes. Offline mode keeps taking sales when the connection drops. When you're back online, sales sync automatically.",
  },
  {
    question: "Will my staff find ServGo difficult to use?",
    answer:
      "No. ServGo is built to be easy to learn. No IT background required—most teams are selling on day one.",
  },
  {
    question: "How do I get started?",
    answer:
      "Book a short demo to see it with your business in mind, or chat with us on WhatsApp to begin setup.",
  },
];

export function LandingFaq() {
  return (
    <Accordion type="single" collapsible className="w-full">
      {faqs.map((item) => (
        <AccordionItem
          key={item.question}
          value={item.question}
          className="border-[#001F5C]/10"
        >
          <AccordionTrigger className="py-5 text-left text-base font-medium text-[#001F5C] hover:no-underline hover:text-[#0066FF] cursor-pointer">
            {item.question}
          </AccordionTrigger>
          <AccordionContent className="pb-5 text-sm leading-relaxed text-[#001F5C]/70">
            {item.answer}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
