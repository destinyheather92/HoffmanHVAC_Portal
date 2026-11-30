// Contract between the browser and the integration server (server/). The types are shared by both;
// the fetch helpers run in the browser.
//
// The server holds every secret (Stripe secret key, QuickBooks client secret and tokens). The
// browser never sees them. When the server isn't running (for example the static Vercel demo),
// `fetchIntegrationStatus()` returns null and the app keeps everything simulated.

import type { QboEntity, QboPayload } from "../domain/accounting";
import type { StripePayout } from "../domain/types";

export interface IntegrationStatus {
  server: true;
  stripe: { configured: boolean; livemode: boolean; problem?: string };
  quickbooks: {
    configured: boolean;
    connected: boolean;
    environment: "sandbox" | "production";
    companyId?: string;
    companyName?: string;
    connectedAt?: string;
    problem?: string;
  };
}

export interface StripeCheckoutCreate {
  appCheckoutId: string;
  amountCents: number;
  /** Shown on Stripe's page and in the Dashboard, e.g. "Hoffman HVAC LLC · Invoice INV-2101". */
  description: string;
  /** Invoice or quote number, stored in Stripe metadata so payments can be found by it. */
  reference: string;
  customerEmail?: string;
  /** The portal page to come back to, e.g. /portal/abc/invoices/inv-1. */
  returnPath: string;
  allowCashApp: boolean;
}

export interface StripeCheckoutCreated {
  sessionId: string;
  url: string;
  livemode: boolean;
}

/** A Checkout Session as the server retrieved it from Stripe with the secret key. */
export interface StripeCheckoutResult {
  sessionId: string;
  appCheckoutId: string | null;
  status: "paid" | "pending" | "open" | "expired";
  amountCents: number;
  livemode: boolean;
  paymentIntentId?: string;
  chargeId?: string;
  method?: "card" | "cash-app-pay";
  methodLabel?: string;
  feeCents?: number;
  receiptUrl?: string;
  paidAt?: string;
}

export interface QboWriteRequest {
  entity: QboEntity;
  action: "create" | "update" | "void";
  payload: QboPayload;
  id?: string;
  syncToken?: string;
}

export interface QboWriteResult {
  id: string;
  syncToken: string;
  /** Invoice total QuickBooks calculated, in cents. */
  totalCents?: number;
}

export interface QboCustomerMatch {
  id: string;
  syncToken: string;
  displayName: string;
  email?: string;
}

export interface QboListEntry {
  id: string;
  name: string;
  type: string;
  subType?: string;
}

export interface QboLookups {
  items: QboListEntry[];
  accounts: QboListEntry[];
}

export type QboAccountKind = "stripe-clearing" | "stripe-fees";

// ---------------------------------------------------------------------------
// Browser helpers
// ---------------------------------------------------------------------------
export class ApiError extends Error {
  status: number;
  /** Worth retrying later (network, server or QuickBooks outage) rather than a problem with the record. */
  transient: boolean;
  constructor(message: string, status: number, transient: boolean) {
    super(message);
    this.status = status;
    this.transient = transient;
  }
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      // The custom header makes cross-site pages unable to send these requests (CORS preflight).
      headers: { "content-type": "application/json", "x-hvac-app": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Couldn't reach the integration server. Is `npm run dev` running?", 0, true);
  }
  const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
  const data = isJson ? ((await res.json().catch(() => null)) as { error?: string; transient?: boolean } | null) : null;
  if (!res.ok || !isJson) throw new ApiError(data?.error ?? `The integration server answered ${res.status}.`, res.status, data?.transient ?? res.status >= 500);
  return data as T;
}

/** null when there's no integration server (everything stays simulated). */
export async function fetchIntegrationStatus(): Promise<IntegrationStatus | null> {
  try {
    const s = await call<IntegrationStatus>("GET", "/api/integrations/status");
    return s && s.server === true ? s : null;
  } catch {
    return null;
  }
}

export const api = {
  stripe: {
    createCheckout: (input: StripeCheckoutCreate) => call<StripeCheckoutCreated>("POST", "/api/stripe/checkout-sessions", input),
    getCheckout: (sessionId: string) => call<StripeCheckoutResult>("GET", `/api/stripe/checkout-sessions/${encodeURIComponent(sessionId)}`),
    payouts: (since: string) => call<{ payouts: StripePayout[] }>("GET", `/api/stripe/payouts?since=${encodeURIComponent(since)}`),
  },
  quickbooks: {
    findCustomer: (displayName: string) => call<{ match: QboCustomerMatch | null }>("POST", "/api/quickbooks/find-customer", { displayName }).then((r) => r.match),
    write: (req: QboWriteRequest) => call<QboWriteResult>("POST", "/api/quickbooks/write", req),
    lookups: () => call<QboLookups>("GET", "/api/quickbooks/lookups"),
    createAccount: (kind: QboAccountKind) => call<QboListEntry>("POST", "/api/quickbooks/accounts", { kind }),
    disconnect: () => call<{ ok: true }>("POST", "/api/quickbooks/disconnect", {}),
  },
};
