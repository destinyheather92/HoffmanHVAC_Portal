// The integration server: a few /api routes mounted into the Vite dev and preview servers (see
// vite.config.ts), so `npm run dev` runs everything. It holds the secrets from .env and answers
// only requests from this computer.
//
// Interim design: the app's records still live in the browser (demo storage), so the browser runs
// the QuickBooks sync and asks this server to make each call. When the production database and
// staff sign-in land, the same Stripe/QuickBooks services move behind authenticated endpoints and
// the sync runs here on a schedule (see NEXT_PHASE.md).

import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { IntegrationStatus, QboAccountKind, QboWriteRequest, StripeCheckoutCreate } from "../src/integrations/api";
import { HttpError, isLoopback, json, readJson, redirect } from "./http";
import { createStripeService, stripeErrorInfo, type StripeService } from "./stripe";
import { createQuickBooksService, type QuickBooksConfig, type QuickBooksService } from "./quickbooks";

export interface IntegrationConfig {
  stripeSecretKey?: string;
  stripeProblem?: string;
  quickbooks: QuickBooksConfig | null;
  appBaseUrl?: string;
  allowRemote: boolean;
}

export function readConfig(env: Record<string, string | undefined>, root: string): IntegrationConfig {
  const v = (k: string) => env[k]?.trim() || undefined;
  const stripeKey = v("STRIPE_SECRET_KEY");
  const stripeOk = !!stripeKey && /^(sk|rk)_(test|live)_/.test(stripeKey);
  const id = v("QUICKBOOKS_CLIENT_ID");
  const secret = v("QUICKBOOKS_CLIENT_SECRET");
  return {
    stripeSecretKey: stripeOk ? stripeKey : undefined,
    stripeProblem: stripeKey && !stripeOk ? "STRIPE_SECRET_KEY must be a secret key starting with sk_test_ or sk_live_ (not the pk_ publishable key)." : undefined,
    quickbooks:
      id && secret
        ? {
            clientId: id,
            clientSecret: secret,
            environment: v("QUICKBOOKS_ENVIRONMENT") === "production" ? "production" : "sandbox",
            redirectUri: v("QUICKBOOKS_REDIRECT_URI") ?? "http://localhost:5173/api/quickbooks/callback",
            dataDir: path.resolve(root, v("INTEGRATIONS_DATA_DIR") ?? ".integrations"),
          }
        : null,
    appBaseUrl: v("APP_BASE_URL"),
    allowRemote: v("INTEGRATIONS_ALLOW_REMOTE") === "true",
  };
}

export function describeConfig(cfg: IntegrationConfig): string {
  const stripe = cfg.stripeSecretKey ? `Stripe ${/_live_/.test(cfg.stripeSecretKey) ? "LIVE" : "test mode"}` : cfg.stripeProblem ? "Stripe key invalid" : "Stripe not configured (simulated)";
  const qbo = cfg.quickbooks ? `QuickBooks ${cfg.quickbooks.environment}` : "QuickBooks not configured (simulated)";
  return `Integrations: ${stripe} · ${qbo}`;
}

type Next = (err?: unknown) => void;

export function createIntegrationsApi(env: Record<string, string | undefined>, root: string) {
  const cfg = readConfig(env, root);
  const stripe: StripeService | null = cfg.stripeSecretKey ? createStripeService(cfg.stripeSecretKey) : null;
  const qbo: QuickBooksService | null = cfg.quickbooks ? createQuickBooksService(cfg.quickbooks) : null;

  const needStripe = () => {
    if (!stripe) throw new HttpError(cfg.stripeProblem ?? "Stripe isn't configured. Add STRIPE_SECRET_KEY to .env and restart.", 409);
    return stripe;
  };
  const needQbo = () => {
    if (!qbo) throw new HttpError("QuickBooks isn't configured. Add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET to .env and restart.", 409);
    return qbo;
  };
  const origin = (req: IncomingMessage) => cfg.appBaseUrl ?? `http://${req.headers.host ?? "localhost:5173"}`;

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const key = `${req.method} ${url.pathname}`;

    if (key === "GET /api/integrations/status") {
      const body: IntegrationStatus = {
        server: true,
        stripe: { configured: !!stripe, livemode: stripe?.livemode ?? false, problem: cfg.stripeProblem },
        quickbooks: qbo ? await qbo.status() : { configured: false, connected: false, environment: "sandbox" },
      };
      return json(res, 200, body);
    }

    // --- Stripe -------------------------------------------------------------
    if (key === "POST /api/stripe/checkout-sessions") {
      const input = await readJson<StripeCheckoutCreate>(req);
      return json(res, 200, await needStripe().createCheckout(input, origin(req)));
    }
    const sessionMatch = url.pathname.match(/^\/api\/stripe\/checkout-sessions\/([^/]+)$/);
    if (req.method === "GET" && sessionMatch) return json(res, 200, await needStripe().getCheckout(decodeURIComponent(sessionMatch[1])));
    if (key === "GET /api/stripe/payouts") return json(res, 200, { payouts: await needStripe().listPayouts(url.searchParams.get("since") ?? "") });

    // --- QuickBooks ---------------------------------------------------------
    if (key === "GET /api/quickbooks/connect") return redirect(res, needQbo().authorizeUrl());
    if (key === "GET /api/quickbooks/callback") {
      try {
        await needQbo().handleCallback(url.searchParams);
        return redirect(res, "/settings/integrations?quickbooks=connected");
      } catch (e) {
        const message = e instanceof Error ? e.message : "QuickBooks sign-in failed.";
        return redirect(res, `/settings/integrations?quickbooks=error&message=${encodeURIComponent(message)}`);
      }
    }
    if (key === "POST /api/quickbooks/disconnect") {
      await needQbo().disconnect();
      return json(res, 200, { ok: true });
    }
    if (key === "GET /api/quickbooks/lookups") return json(res, 200, await needQbo().lookups());
    if (key === "POST /api/quickbooks/accounts") {
      const { kind } = await readJson<{ kind: QboAccountKind }>(req);
      return json(res, 200, await needQbo().createAccount(kind));
    }
    if (key === "POST /api/quickbooks/find-customer") {
      const { displayName } = await readJson<{ displayName: string }>(req);
      return json(res, 200, { match: await needQbo().findCustomer(displayName) });
    }
    if (key === "POST /api/quickbooks/write") return json(res, 200, await needQbo().write(await readJson<QboWriteRequest>(req)));

    throw new HttpError("Not found.", 404);
  }

  return async function integrationsMiddleware(req: IncomingMessage, res: ServerResponse, next: Next) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/api/")) return next();
    try {
      if (!cfg.allowRemote && !isLoopback(req.socket.remoteAddress)) throw new HttpError("The integration server only answers requests from this computer.", 403);
      // Custom header: a page on another site can't send it without a CORS preflight this server never approves.
      if (req.method !== "GET" && req.headers["x-hvac-app"] !== "1") throw new HttpError("Missing app header.", 403);
      await route(req, res, url);
    } catch (e) {
      const s = stripeErrorInfo(e);
      if (s) return json(res, s.status, { error: s.message, transient: s.transient });
      if (e instanceof HttpError) return json(res, e.status, { error: e.message, transient: e.transient });
      console.error("[integrations]", e);
      return json(res, 500, { error: "The integration server hit an unexpected error. See the terminal.", transient: true });
    }
  };
}
