// Turning a Stripe-verified checkout into the app's payment event.
//
// Event IDs are derived from the Stripe session and outcome, so the same result arriving twice
// (return page + background check) is applied once (processPaymentEvent de-duplicates by ID).

import type { PaymentEvent } from "../domain/types";
import type { StripeCheckoutResult } from "./api";

export function eventFromStripeCheckout(r: StripeCheckoutResult, appCheckoutId: string, fallbackNow: string): PaymentEvent | null {
  if (r.status === "open") return null;
  const type: PaymentEvent["type"] = r.status === "paid" ? "payment.succeeded" : r.status === "pending" ? "payment.pending" : "payment.failed";
  return {
    id: `stripe:${r.sessionId}:${r.status}`,
    type,
    checkoutId: appCheckoutId,
    amountCents: r.amountCents,
    method: r.method ?? "card",
    occurredAt: r.paidAt ?? fallbackNow,
    failureReason: r.status === "expired" ? "The Stripe checkout expired before payment" : undefined,
    provider:
      r.status === "paid"
        ? {
            provider: "stripe",
            livemode: r.livemode,
            checkoutSessionId: r.sessionId,
            paymentIntentId: r.paymentIntentId,
            chargeId: r.chargeId,
            methodLabel: r.methodLabel,
            feeCents: r.feeCents,
            receiptUrl: r.receiptUrl,
          }
        : undefined,
  };
}
