// Payment-provider boundary.
//
// The app never collects or stores card numbers. Online payments go through a provider-hosted
// checkout (planned: Stripe, with Cash App Pay where eligible). The provider's server-verified
// events are the source of truth: a balance changes only when a "payment.succeeded" event is
// processed, and each event id is processed at most once.
//
// Two implementations share these ledger rules:
// - Simulated (no accounts needed): a stand-in hosted page that lets you choose success / pending /
//   failure.
// - Stripe (when the integration server has a Stripe key): the server creates a Stripe Checkout
//   Session, the customer pays on Stripe's page, and the server retrieves the result from Stripe
//   with the secret key. That verified result becomes a PaymentEvent (see src/integrations/stripe.ts).

import type { Cents, CheckoutSession, PaymentEvent, PaymentTarget, ProviderPaymentDetails } from "./types";
import { pctOf } from "./money";

export interface CreateCheckoutInput {
  customerId: string;
  target: PaymentTarget;
  amountCents: Cents;
  method: "card" | "cash-app-pay";
}

export interface PaymentGateway {
  readonly name: string;
  readonly simulated: boolean;
  /** Creates a provider-hosted checkout and returns where to send the customer. */
  createCheckout(input: CreateCheckoutInput): Promise<{ checkoutId: string; hostedUrl: string }>;
  /** Verifies a provider webhook (signature check in production) and returns the event. */
  verifyEvent(raw: unknown): PaymentEvent;
}

export type SimulatedOutcome = "success" | "pending" | "failure";

/** Stripe's standard US card rate (2.9% + 30¢), used only to give simulated payments a realistic fee. */
export function simulatedFee(amountCents: Cents): Cents {
  return pctOf(amountCents, 2.9) + 30;
}

export function simulatedEvent(session: CheckoutSession, outcome: SimulatedOutcome, at: string, eventId: string): PaymentEvent {
  const method = session.method ?? "card";
  const tag = session.id.replace(/[^a-z0-9]/gi, "").slice(-10);
  const provider: ProviderPaymentDetails | undefined =
    outcome === "success"
      ? { provider: "simulated", livemode: false, paymentIntentId: `pi_sim_${tag}`, chargeId: `ch_sim_${tag}`, methodLabel: method === "card" ? "Visa •••• 4242" : "Cash App Pay", feeCents: simulatedFee(session.amountCents) }
      : undefined;
  return {
    id: eventId,
    type: outcome === "success" ? "payment.succeeded" : outcome === "pending" ? "payment.pending" : "payment.failed",
    checkoutId: session.id,
    amountCents: session.amountCents,
    method,
    occurredAt: at,
    failureReason: outcome === "failure" ? "Card declined (simulated)" : undefined,
    provider,
  };
}
