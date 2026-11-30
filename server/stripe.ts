// Stripe: hosted Checkout for invoices and deposits, payment confirmation, and payouts.
//
// The app never sees card numbers. The customer pays on Stripe's page; afterwards the server
// retrieves the Checkout Session from Stripe with the secret key, so the result can be trusted.
// Payment methods shown (cards incl. Apple Pay / Google Pay, Cash App Pay) are turned on in the
// Stripe Dashboard; `allowed_payment_method_types` only narrows that list.

import Stripe from "stripe";
import type { StripeCheckoutCreate, StripeCheckoutCreated, StripeCheckoutResult } from "../src/integrations/api";
import type { StripePayout } from "../src/domain/types";
import { HttpError } from "./http";

const BRAND: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay" };
const WALLET: Record<string, string> = { apple_pay: "Apple Pay", google_pay: "Google Pay", samsung_pay: "Samsung Pay", link: "Link" };

/** Pure: a retrieved Checkout Session (with payment_intent.latest_charge.balance_transaction expanded) → what the app needs. */
export function normalizeCheckoutSession(s: Stripe.Checkout.Session): StripeCheckoutResult {
  const pi = s.payment_intent && typeof s.payment_intent === "object" ? s.payment_intent : null;
  const charge = pi?.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge : null;
  const bt = charge?.balance_transaction && typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
  const pmd = charge?.payment_method_details;
  const status: StripeCheckoutResult["status"] =
    s.payment_status === "paid" || s.payment_status === "no_payment_required" ? "paid" : s.status === "complete" ? "pending" : s.status === "expired" ? "expired" : "open";
  let method: StripeCheckoutResult["method"];
  let methodLabel: string | undefined;
  if (pmd?.type === "cashapp") {
    method = "cash-app-pay";
    methodLabel = "Cash App Pay";
  } else if (pmd?.type === "card" && pmd.card) {
    method = "card";
    const wallet = pmd.card.wallet?.type ? WALLET[pmd.card.wallet.type] ?? pmd.card.wallet.type : "";
    methodLabel = `${wallet ? `${wallet} · ` : ""}${BRAND[pmd.card.brand ?? ""] ?? pmd.card.brand ?? "Card"} •••• ${pmd.card.last4 ?? "????"}`;
  } else if (pmd?.type) {
    method = "card";
    methodLabel = pmd.type;
  }
  return {
    sessionId: s.id,
    appCheckoutId: s.client_reference_id ?? s.metadata?.app_checkout_id ?? null,
    status,
    amountCents: s.amount_total ?? 0,
    livemode: s.livemode,
    paymentIntentId: pi?.id ?? (typeof s.payment_intent === "string" ? s.payment_intent : undefined),
    chargeId: charge?.id,
    method,
    methodLabel,
    feeCents: bt?.fee,
    receiptUrl: charge?.receipt_url ?? undefined,
    paidAt: charge && status === "paid" ? new Date(charge.created * 1000).toISOString() : undefined,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createStripeService(secretKey: string) {
  const stripe = new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 20_000 });
  const livemode = /^(sk|rk)_live_/.test(secretKey);

  return {
    livemode,

    async createCheckout(input: StripeCheckoutCreate, origin: string): Promise<StripeCheckoutCreated> {
      if (!Number.isInteger(input.amountCents) || input.amountCents < 50 || input.amountCents > 10_000_000) throw new HttpError("Online payments must be between $0.50 and $100,000.", 400);
      if (typeof input.appCheckoutId !== "string" || !input.appCheckoutId) throw new HttpError("Missing checkout ID.", 400);
      if (typeof input.returnPath !== "string" || !/^\/portal\/[\w-]+\//.test(input.returnPath)) throw new HttpError("Checkout must return to a customer portal page.", 400);
      const back = new URL(input.returnPath, origin);
      const page = `${back.origin}${back.pathname}`;
      const description = String(input.description ?? "Payment").slice(0, 200);
      const metadata = { app_checkout_id: input.appCheckoutId, reference: String(input.reference ?? "").slice(0, 100) };
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: input.amountCents, product_data: { name: description } } }],
          allowed_payment_method_types: input.allowCashApp ? ["card", "cashapp"] : ["card"],
          customer_email: input.customerEmail && EMAIL.test(input.customerEmail) ? input.customerEmail : undefined,
          client_reference_id: input.appCheckoutId,
          metadata,
          payment_intent_data: { description, metadata },
          submit_type: "pay",
          // {CHECKOUT_SESSION_ID} is filled in by Stripe on the way back.
          success_url: `${page}?stripe_session={CHECKOUT_SESSION_ID}`,
          cancel_url: `${page}?stripe_canceled=1`,
        },
        // Pressing Pay twice for the same checkout returns the same Stripe session.
        { idempotencyKey: `hvac-checkout-${input.appCheckoutId}` }
      );
      if (!session.url) throw new HttpError("Stripe didn't return a checkout page.", 502, true);
      return { sessionId: session.id, url: session.url, livemode: session.livemode };
    },

    async getCheckout(sessionId: string): Promise<StripeCheckoutResult> {
      if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) throw new HttpError("That isn't a Stripe checkout ID.", 400);
      const s = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge.balance_transaction"] });
      return normalizeCheckoutSession(s);
    },

    /** Paid payouts arriving on or after `since` (YYYY-MM-DD). */
    async listPayouts(since: string): Promise<StripePayout[]> {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new HttpError("Give a start date like 2026-12-01.", 400);
      const gte = Math.floor(Date.parse(`${since}T00:00:00Z`) / 1000);
      const out: StripePayout[] = [];
      for await (const p of stripe.payouts.list({ status: "paid", arrival_date: { gte }, limit: 100 })) {
        if (p.currency !== "usd") continue;
        out.push({ id: p.id, amountCents: p.amount, arrivalDate: new Date(p.arrival_date * 1000).toISOString().slice(0, 10), livemode: p.livemode });
        if (out.length >= 500) break;
      }
      return out;
    },
  };
}

export type StripeService = ReturnType<typeof createStripeService>;

/** Stripe SDK errors → a status and a plain message. */
export function stripeErrorInfo(e: unknown): { status: number; message: string; transient: boolean } | null {
  if (!(e instanceof Stripe.errors.StripeError)) return null;
  if (e.type === "StripeAuthenticationError") return { status: 502, message: "Stripe rejected the secret key in .env (STRIPE_SECRET_KEY).", transient: false };
  if (e.type === "StripeConnectionError") return { status: 502, message: "Couldn't reach Stripe.", transient: true };
  const status = e.statusCode ?? 502;
  return { status: status >= 500 ? 502 : status, message: `Stripe: ${e.message}`, transient: status >= 500 || e.type === "StripeRateLimitError" };
}
