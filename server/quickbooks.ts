// QuickBooks Online: OAuth 2.0 sign-in, token storage and refresh, and the few Accounting API
// calls the sync needs (find a customer, create/update/void a record, list items and accounts).
//
// Tokens are kept in .integrations/quickbooks.json on this computer (git-ignored). Access tokens
// last an hour and are refreshed automatically; the refresh token is replaced whenever Intuit
// issues a new one. If Intuit reports the connection revoked or expired, the file is cleared and
// the app asks the owner to connect again.

import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { QboAccountKind, QboCustomerMatch, QboListEntry, QboLookups, QboWriteRequest, QboWriteResult } from "../src/integrations/api";
import { HttpError } from "./http";

const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const API_BASE = { sandbox: "https://sandbox-quickbooks.api.intuit.com", production: "https://quickbooks.api.intuit.com" } as const;
/** Intuit runs every request at 75+ since Aug 2025; sending it explicitly keeps behavior fixed. */
const MINOR_VERSION = "75";
const ENTITIES = new Set(["Customer", "Invoice", "Payment", "Purchase", "Transfer"]);

export interface QuickBooksConfig {
  clientId: string;
  clientSecret: string;
  environment: "sandbox" | "production";
  redirectUri: string;
  dataDir: string;
}

interface Connection {
  realmId: string;
  companyName: string;
  environment: "sandbox" | "production";
  connectedAt: string;
  accessToken: string;
  accessTokenExpiresAt: number;
  refreshToken: string;
  refreshTokenExpiresAt?: number;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  x_refresh_token_expires_in?: number;
}

/** QuickBooks API failure. `code` is Intuit's error code (e.g. "6240" duplicate name, "5010" stale object). */
export class QboError extends HttpError {
  code?: string;
  constructor(message: string, status: number, transient: boolean, code?: string) {
    super(message, status, transient);
    this.code = code;
  }
}

/** Escape a value for a QuickBooks query string literal. */
export function qboQuote(s: string): string {
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

/** Turn an Intuit error body into one readable sentence. */
export function faultMessage(status: number, data: unknown): { message: string; code?: string } {
  const d = data as { Fault?: { Error?: { Message?: string; Detail?: string; code?: string }[] }; fault?: { error?: { message?: string; detail?: string; code?: string }[] } } | null;
  const e = d?.Fault?.Error?.[0];
  const e2 = d?.fault?.error?.[0];
  const message = e ? [e.Message, e.Detail].filter(Boolean).join(": ") : e2 ? [e2.message, e2.detail].filter(Boolean).join(": ") : `QuickBooks answered ${status}`;
  return { message: `QuickBooks: ${message}`, code: e?.code ?? e2?.code };
}

export function createQuickBooksService(cfg: QuickBooksConfig) {
  const file = path.join(cfg.dataDir, "quickbooks.json");
  const pendingStates = new Map<string, number>();
  let conn: Connection | null | undefined;
  let refreshing: Promise<Connection> | null = null;
  let problem: string | undefined;

  async function load(): Promise<Connection | null> {
    if (conn !== undefined) return conn;
    try {
      conn = JSON.parse(await fs.readFile(file, "utf8")) as Connection;
    } catch {
      conn = null;
    }
    return conn;
  }

  async function save(next: Connection | null) {
    conn = next;
    if (next) {
      await fs.mkdir(cfg.dataDir, { recursive: true });
      await fs.writeFile(file, JSON.stringify(next, null, 2), { mode: 0o600 });
    } else {
      await fs.rm(file, { force: true });
    }
  }

  const basicAuth = () => `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`;

  async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
    let res: Response;
    try {
      res = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new QboError("Couldn't reach QuickBooks sign-in.", 502, true);
    }
    const data = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string; error_description?: string };
    if (!res.ok || !data.access_token) {
      const code = data.error;
      const msg = code === "invalid_client" ? "QuickBooks rejected the client ID/secret in .env." : `QuickBooks sign-in failed: ${data.error_description ?? code ?? res.status}`;
      throw new QboError(msg, 502, res.status >= 500, code);
    }
    return data as TokenResponse;
  }

  function fromTokens(t: TokenResponse, base: Omit<Connection, "accessToken" | "accessTokenExpiresAt" | "refreshToken" | "refreshTokenExpiresAt"> & { refreshToken?: string }): Connection {
    return {
      ...base,
      accessToken: t.access_token,
      accessTokenExpiresAt: Date.now() + t.expires_in * 1000,
      refreshToken: t.refresh_token ?? base.refreshToken ?? "",
      refreshTokenExpiresAt: t.x_refresh_token_expires_in ? Date.now() + t.x_refresh_token_expires_in * 1000 : undefined,
    };
  }

  async function current(forceRefresh = false): Promise<Connection> {
    const c = await load();
    if (!c) throw new QboError(problem ?? "QuickBooks isn't connected. Connect it in Settings → Integrations.", 409, false, "not_connected");
    if (!forceRefresh && c.accessTokenExpiresAt - 120_000 > Date.now()) return c;
    refreshing ??= (async () => {
      try {
        const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: c.refreshToken });
        const next = fromTokens(t, c);
        await save(next);
        return next;
      } catch (e) {
        if (e instanceof QboError && e.code === "invalid_grant") {
          problem = "The QuickBooks connection expired or was disconnected in QuickBooks. Connect again.";
          await save(null);
        }
        throw e;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  async function request<T = Record<string, unknown>>(method: "GET" | "POST", apiPath: string, body?: unknown, retried = false): Promise<T> {
    const c = await current();
    const url = `${API_BASE[c.environment]}/v3/company/${c.realmId}${apiPath}${apiPath.includes("?") ? "&" : "?"}minorversion=${MINOR_VERSION}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${c.accessToken}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new QboError("Couldn't reach QuickBooks.", 502, true);
    }
    if (res.status === 401 && !retried) {
      await current(true);
      return request<T>(method, apiPath, body, true);
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* non-JSON error page */
    }
    if (!res.ok || (data && typeof data === "object" && "Fault" in data)) {
      const { message, code } = faultMessage(res.status, data);
      const tid = res.headers.get("intuit_tid");
      console.warn(`[quickbooks] ${method} ${apiPath.split("?")[0]} → ${res.status} ${code ?? ""} ${message}${tid ? ` (intuit_tid ${tid})` : ""}`);
      throw new QboError(message, res.status >= 500 ? 502 : 422, res.status >= 500 || res.status === 429 || res.status === 401, code);
    }
    return data as T;
  }

  type QueryResponse = { QueryResponse?: Record<string, Record<string, unknown>[] | undefined> };
  async function query(q: string): Promise<Record<string, Record<string, unknown>[] | undefined>> {
    const r = await request<QueryResponse>("GET", `/query?query=${encodeURIComponent(q)}`);
    return r.QueryResponse ?? {};
  }

  return {
    environment: cfg.environment,

    async status() {
      const c = await load();
      return {
        configured: true,
        connected: !!c,
        environment: c?.environment ?? cfg.environment,
        companyId: c?.realmId,
        companyName: c?.companyName || undefined,
        connectedAt: c?.connectedAt,
        problem: c ? undefined : problem,
      };
    },

    /** Where "Connect to QuickBooks" sends the owner. The state value guards the callback. */
    authorizeUrl(): string {
      const state = crypto.randomBytes(16).toString("hex");
      const now = Date.now();
      for (const [k, exp] of pendingStates) if (exp < now) pendingStates.delete(k);
      pendingStates.set(state, now + 10 * 60_000);
      const u = new URL(AUTH_URL);
      u.search = new URLSearchParams({ client_id: cfg.clientId, response_type: "code", scope: "com.intuit.quickbooks.accounting", redirect_uri: cfg.redirectUri, state }).toString();
      return u.toString();
    },

    async handleCallback(q: URLSearchParams): Promise<{ companyName: string }> {
      const state = q.get("state") ?? "";
      const exp = pendingStates.get(state);
      pendingStates.delete(state);
      if (q.get("error")) throw new QboError(q.get("error") === "access_denied" ? "QuickBooks access wasn't approved." : `QuickBooks returned: ${q.get("error")}`, 400, false);
      if (!exp || exp < Date.now()) throw new QboError("That QuickBooks sign-in expired. Press Connect again.", 400, false);
      const code = q.get("code");
      const realmId = q.get("realmId");
      if (!code || !realmId) throw new QboError("QuickBooks didn't send back a company. Press Connect again.", 400, false);
      const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri });
      await save(fromTokens(t, { realmId, companyName: "", environment: cfg.environment, connectedAt: new Date().toISOString() }));
      problem = undefined;
      try {
        const info = await request<{ CompanyInfo?: { CompanyName?: string } }>("GET", `/companyinfo/${realmId}`);
        const c = await load();
        if (c) await save({ ...c, companyName: info.CompanyInfo?.CompanyName ?? "" });
      } catch {
        /* the name is cosmetic */
      }
      return { companyName: (await load())?.companyName ?? "" };
    },

    async disconnect() {
      const c = await load();
      if (c) {
        await fetch(REVOKE_URL, {
          method: "POST",
          headers: { Authorization: basicAuth(), "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ token: c.refreshToken }),
          signal: AbortSignal.timeout(15_000),
        }).catch(() => undefined);
      }
      problem = undefined;
      await save(null);
    },

    async findCustomer(displayName: string): Promise<QboCustomerMatch | null> {
      if (typeof displayName !== "string" || !displayName.trim()) throw new HttpError("Missing customer name.", 400);
      const r = await query(`select * from Customer where DisplayName = ${qboQuote(displayName.trim())}`);
      const c = r.Customer?.[0] as { Id: string; SyncToken: string; DisplayName: string; PrimaryEmailAddr?: { Address?: string } } | undefined;
      return c ? { id: c.Id, syncToken: c.SyncToken, displayName: c.DisplayName, email: c.PrimaryEmailAddr?.Address } : null;
    },

    async write(req: QboWriteRequest): Promise<QboWriteResult> {
      if (!ENTITIES.has(req.entity)) throw new HttpError("That kind of record isn't synced.", 400);
      if (!req.payload || typeof req.payload !== "object" || Array.isArray(req.payload)) throw new HttpError("Missing record.", 400);
      const name = req.entity.toLowerCase();
      const send = (syncToken?: string) => {
        if (req.action === "create") return request<Record<string, Record<string, unknown>>>("POST", `/${name}`, req.payload);
        if (!req.id) throw new HttpError("Missing QuickBooks ID.", 400);
        if (req.action === "update") return request<Record<string, Record<string, unknown>>>("POST", `/${name}`, { ...req.payload, Id: req.id, SyncToken: syncToken, sparse: true });
        if (req.entity === "Invoice") return request<Record<string, Record<string, unknown>>>("POST", "/invoice?operation=void", { Id: req.id, SyncToken: syncToken });
        if (req.entity === "Payment") return request<Record<string, Record<string, unknown>>>("POST", "/payment?operation=update&include=void", { Id: req.id, SyncToken: syncToken, sparse: true });
        throw new HttpError(`A ${req.entity} can't be voided from the app.`, 400);
      };
      let data: Record<string, Record<string, unknown>>;
      try {
        data = await send(req.syncToken);
      } catch (e) {
        // Someone edited it in QuickBooks since the last sync: fetch the current version and retry once.
        if (!(e instanceof QboError && e.code === "5010" && req.id)) throw e;
        const fresh = await request<Record<string, { SyncToken?: string }>>("GET", `/${name}/${encodeURIComponent(req.id)}`);
        data = await send(fresh[req.entity]?.SyncToken);
      }
      const rec = data[req.entity] as { Id: string; SyncToken: string; TotalAmt?: number } | undefined;
      if (!rec?.Id) throw new QboError("QuickBooks didn't return the saved record.", 502, true);
      return { id: rec.Id, syncToken: rec.SyncToken, totalCents: typeof rec.TotalAmt === "number" ? Math.round(rec.TotalAmt * 100) : undefined };
    },

    async lookups(): Promise<QboLookups> {
      const [items, accounts] = await Promise.all([query("select * from Item where Active = true maxresults 1000"), query("select * from Account where Active = true maxresults 1000")]);
      type Row = { Id: string; Name: string; FullyQualifiedName?: string; Type?: string; AccountType?: string; AccountSubType?: string };
      return {
        items: ((items.Item ?? []) as Row[]).filter((i) => ["Service", "NonInventory", "Inventory"].includes(i.Type ?? "")).map((i) => ({ id: i.Id, name: i.FullyQualifiedName ?? i.Name, type: i.Type ?? "" })),
        accounts: ((accounts.Account ?? []) as Row[]).map((a) => ({ id: a.Id, name: a.FullyQualifiedName ?? a.Name, type: a.AccountType ?? "", subType: a.AccountSubType })),
      };
    },

    /** Find or create the two Stripe bookkeeping accounts. Only these two can be created from the app. */
    async createAccount(kind: QboAccountKind): Promise<QboListEntry> {
      const defs: Record<QboAccountKind, { Name: string; AccountType: string; AccountSubType: string }> = {
        "stripe-clearing": { Name: "Stripe Clearing", AccountType: "Bank", AccountSubType: "Checking" },
        "stripe-fees": { Name: "Stripe Fees", AccountType: "Expense", AccountSubType: "BankCharges" },
      };
      const def = defs[kind];
      if (!def) throw new HttpError("Unknown account.", 400);
      type Acct = { Id: string; Name: string; AccountType: string; AccountSubType?: string };
      const existing = (await query(`select * from Account where Name = ${qboQuote(def.Name)}`)).Account?.[0] as Acct | undefined;
      const a = existing ?? ((await request<{ Account: Acct }>("POST", "/account", def)).Account);
      return { id: a.Id, name: a.Name, type: a.AccountType, subType: a.AccountSubType };
    },
  };
}

export type QuickBooksService = ReturnType<typeof createQuickBooksService>;
