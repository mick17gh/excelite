import { NextRequest, NextResponse } from "next/server";
import { runWithTenant } from "@/lib/tenant/context";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  buildPublicStoreConfig,
  getOrganizationForStorefront,
  getPaystackSecretForOrganization,
} from "@/lib/storefront/config";
import { buildPaystackInitializeBody } from "@/lib/paystack/initialize";
import { resolveBranchSubaccountForCheckout } from "@/lib/paystack/order-settlement";
import {
  isAllowedPaystackCallbackUrl,
  resolvePaystackCallbackFromRequest,
} from "@/lib/storefront/paystack-callback";

const payloadSchema = z.object({
  orderNumber: z.string().min(4),
  email: z.string().email(),
  callbackUrl: z.string().url().optional(),
});

function buildPaystackReference(orderNumber: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `PSTK-${orderNumber}-${ts}-${rand}`;
}

async function handlePOST(req: NextRequest, context: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await context.params;
  const secret = await getPaystackSecretForOrganization(organizationId);
  if (!secret) {
    return NextResponse.json({ error: "Paystack is not configured" }, { status: 400 });
  }

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const order = await db.order.findUnique({
    where: { orderNumber: parsed.data.orderNumber },
    include: {
      branch: {
        select: {
          id: true,
          organizationId: true,
          currency: true,
          paystackSubaccountCode: true,
          paystackSubaccountActive: true,
          organization: {
            select: {
              paystackEnabled: true,
              paystackDashboardEnabled: true,
              features: true,
            },
          },
        },
      },
    },
  });
  if (!order || order.branch.organizationId !== organizationId) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  if (order.status === "CANCELLED") {
    return NextResponse.json({ error: "Cannot initialize payment for cancelled order" }, { status: 400 });
  }
  if (order.paymentStatus === "PAID") {
    return NextResponse.json({ error: "Order is already paid" }, { status: 409 });
  }

  const org = order.branch.organization;
  if (!org) {
    return NextResponse.json({ error: "Organization not found for branch" }, { status: 400 });
  }

  const settlement = resolveBranchSubaccountForCheckout(org, order.branch, "storefront");
  if (!settlement.ok) {
    return NextResponse.json({ error: settlement.error }, { status: 400 });
  }

  const reference = buildPaystackReference(order.orderNumber);

  const callbackUrl = resolvePaystackCallbackFromRequest(
    req,
    order.orderNumber,
    parsed.data.callbackUrl,
  );
  if (callbackUrl) {
    const orgRow = await getOrganizationForStorefront(organizationId);
    const orgConfig = orgRow ? buildPublicStoreConfig(orgRow) : null;
    if (
      !isAllowedPaystackCallbackUrl(callbackUrl, {
        requestOrigin: req.headers.get("origin"),
        orgConfig,
      })
    ) {
      return NextResponse.json({ error: "Invalid payment callback URL" }, { status: 400 });
    }
  }

  const initResponse = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(
      buildPaystackInitializeBody({
        email: parsed.data.email,
        amount: Math.round(Number(order.total) * 100),
        reference,
        callbackUrl: callbackUrl || undefined,
        currency: order.branch.currency || "GHS",
        subaccountCode: settlement.subaccountCode,
        metadata: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          organizationId,
          branchId: order.branch.id,
        },
      }),
    ),
  });

  if (!initResponse.ok) {
    const body = await initResponse.text();
    return NextResponse.json({ error: "Failed to initialize payment", details: body }, { status: 502 });
  }

  const data = await initResponse.json();
  await db.payment.create({
    data: {
      orderId: order.id,
      reference,
      amount: Number(order.total),
      currency: order.branch.currency || "GHS",
      status: "PENDING",
      provider: "paystack",
      metadata: {
        phase: "initialize",
        paystack: data.data,
      },
    },
  });

  return NextResponse.json({
    data: {
      authorizationUrl: data.data.authorization_url,
      accessCode: data.data.access_code,
      reference,
    },
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await context.params;
  return runWithTenant(organizationId, () => handlePOST(req, context));
}
