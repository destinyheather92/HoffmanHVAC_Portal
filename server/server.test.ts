// Integration server: pure pieces (no network).

import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { normalizeCheckoutSession } from "./stripe";
import { faultMessage, qboQuote } from "./quickbooks";
import { readConfig } from "./api";

const session = (over: Record<string, unknown>) =>
  ({ id: "cs_test_1", object: "checkout.session", client_reference_id: "chk-1", metadata: {}, amount_total: 52000, livemode: false, status: "complete", payment_status: "paid", payment_intent: null, ...over }) as unknown as Stripe.Checkout.Session;

const paidIntent = (pmd: Record<string, unknown>) => ({
  id: "pi_1",
  latest_charge: { id: "ch_1", created: 1795000000, receipt_url: "https://pay.stripe.com/receipts/x", balance_transaction: { fee: 1538 }, payment_method_details: pmd },
});

describe("Stripe checkout results", () => {
  it("a paid card checkout → IDs, card label, fee", () => {
    const r = normalizeCheckoutSession(session({ payment_intent: paidIntent({ type: "card", card: { brand: "visa", last4: "4242", wallet: null } }) }));
    expect(r).toMatchObject({ sessionId: "cs_test_1", appCheckoutId: "chk-1", status: "paid", amountCents: 52000, paymentIntentId: "pi_1", chargeId: "ch_1", method: "card", methodLabel: "Visa •••• 4242", feeCents: 1538 });
    expect(r.paidAt).toBe(new Date(1795000000 * 1000).toISOString());
  });

  it("wallets and Cash App Pay are labeled", () => {
    expect(normalizeCheckoutSession(session({ payment_intent: paidIntent({ type: "card", card: { brand: "mastercard", last4: "4444", wallet: { type: "apple_pay" } } }) })).methodLabel).toBe("Apple Pay · Mastercard •••• 4444");
    expect(normalizeCheckoutSession(session({ payment_intent: paidIntent({ type: "cashapp", cashapp: {} }) }))).toMatchObject({ method: "cash-app-pay", methodLabel: "Cash App Pay" });
  });

  it("status: complete-but-unpaid is pending; open and expired are not payments", () => {
    expect(normalizeCheckoutSession(session({ payment_status: "unpaid" })).status).toBe("pending");
    expect(normalizeCheckoutSession(session({ status: "open", payment_status: "unpaid" })).status).toBe("open");
    expect(normalizeCheckoutSession(session({ status: "expired", payment_status: "unpaid" })).status).toBe("expired");
  });
});

describe("QuickBooks helpers", () => {
  it("quotes query values safely", () => {
    expect(qboQuote("O'Neil's HVAC")).toBe("'O\\'Neil\\'s HVAC'");
  });

  it("turns Intuit faults into one sentence with the code", () => {
    expect(faultMessage(400, { Fault: { Error: [{ Message: "Duplicate Name Exists Error", Detail: "The name supplied already exists.", code: "6240" }], type: "ValidationFault" } })).toEqual({ message: "QuickBooks: Duplicate Name Exists Error: The name supplied already exists.", code: "6240" });
  });
});

describe("config", () => {
  it("rejects a publishable key in place of the secret key", () => {
    const cfg = readConfig({ STRIPE_SECRET_KEY: "pk_test_abc" }, "/tmp");
    expect(cfg.stripeSecretKey).toBeUndefined();
    expect(cfg.stripeProblem).toMatch(/sk_test_/);
  });

  it("QuickBooks needs both keys; defaults to sandbox and the dev callback", () => {
    expect(readConfig({ QUICKBOOKS_CLIENT_ID: "x" }, "/tmp").quickbooks).toBeNull();
    expect(readConfig({ QUICKBOOKS_CLIENT_ID: "x", QUICKBOOKS_CLIENT_SECRET: "y" }, "/tmp").quickbooks).toMatchObject({ environment: "sandbox", redirectUri: "http://localhost:5173/api/quickbooks/callback" });
  });
});
