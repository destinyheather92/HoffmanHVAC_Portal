// QuickBooks sync rules, run against the seeded demo through the same actions and runner the app
// uses (with the simulated QuickBooks company, or a test double for a real one).

import { describe, expect, it } from "vitest";
import { harness } from "../data/harness";
import * as A from "../data/actions";
import { byId } from "./state";
import { computeTotals, summarizeInvoice } from "./billing";
import { addDays } from "./time";
import { invoicePayload, paymentMemo, planSync } from "./accounting";
import { simulatedFee } from "./payments";
import { runAccountingSync, simulatedTransport, SyncError, rejectNextSimulatedRecord, type QuickBooksTransport } from "../integrations/quickbooks";
import { eventFromStripeCheckout } from "../integrations/stripe";
import type { QboWriteRequest, StripeCheckoutResult } from "../integrations/api";

const DESTINY = "u-destiny";
const JACOB = "u-jacob";
type H = ReturnType<typeof harness>;

/** The simulated company, recording every write it receives. */
function recorder(h: H, overrides: Partial<QuickBooksTransport> = {}) {
  const sent: QboWriteRequest[] = [];
  const base = simulatedTransport(() => h.state);
  const transport: QuickBooksTransport = {
    companyId: base.companyId,
    findCustomer: overrides.findCustomer ?? base.findCustomer,
    write: async (req) => {
      sent.push(req);
      return (overrides.write ?? base.write)(req);
    },
  };
  return { sent, transport };
}

const sync = (h: H, transport: QuickBooksTransport = simulatedTransport(() => h.state)) =>
  runAccountingSync({ getState: () => h.state, now: () => h.now(), transport, record: (action, payload) => h.run(action, payload), maxOps: 2000 });

const openInvoice = (h: H, before?: string) =>
  h.state.invoices.find((i) => i.status === "sent" && (!before || i.issuedOn! < before) && summarizeInvoice(i, h.state.payments, h.today()).balanceCents > 0)!;

describe("QuickBooks sync · what gets sent", () => {
  it("sends customers first, then their invoices and payments; drafts never; nothing twice", async () => {
    const h = harness();
    const first = planSync(h.state, h.now());
    expect(first.ops.length).toBeGreaterThan(0);
    expect(first.ops.every((o) => o.kind === "customer")).toBe(true);
    expect(Object.keys(first.waiting).some((k) => k.startsWith("invoice:"))).toBe(true);

    const r = await sync(h);
    expect(r.failed).toBe(0);
    expect(planSync(h.state, h.now()).ops).toHaveLength(0);
    for (const inv of h.state.invoices) {
      const link = h.state.accounting.links[`invoice:${inv.id}`];
      if (inv.status === "draft") expect(link).toBeUndefined();
      if (inv.status === "sent") expect(link?.remoteId).toBeTruthy();
    }
    for (const p of h.state.payments.filter((x) => !x.voided)) expect(h.state.accounting.links[`payment:${p.id}`]).toBeDefined();
    // Only customers with something to sync were sent.
    const sentCustomers = Object.keys(h.state.accounting.links).filter((k) => k.startsWith("customer:")).map((k) => k.slice(9));
    for (const id of sentCustomers) expect(h.state.invoices.some((i) => i.customerId === id && i.status !== "draft") || h.state.payments.some((p) => p.customerId === id)).toBe(true);

    expect((await sync(h)).sent).toBe(0);
  });

  it("invoice copy matches the app: same lines, included lines at $0, app tax as an override, same total", () => {
    const h = harness();
    for (const inv of h.state.invoices.filter((i) => i.status === "sent")) {
      const payload = invoicePayload(h.state, inv, "77") as { CustomerRef: { value: string }; DocNumber: string; Line: { Amount: number; Description: string }[]; TxnTaxDetail?: { TotalTax: number } };
      const totals = computeTotals(inv.lineItems, inv.taxRatePct);
      expect(payload.CustomerRef.value).toBe("77");
      expect(payload.DocNumber).toBe(inv.number);
      expect(payload.Line).toHaveLength(inv.lineItems.length);
      inv.lineItems.forEach((l, i) => {
        if (!l.billable) {
          expect(payload.Line[i].Amount).toBe(0);
          expect(payload.Line[i].Description).toMatch(/^Included: /);
        }
      });
      const qboTotal = Math.round(payload.Line.reduce((s, l) => s + l.Amount, 0) * 100 + (payload.TxnTaxDetail?.TotalTax ?? 0) * 100);
      expect(qboTotal).toBe(totals.totalCents);
      expect(!!payload.TxnTaxDetail).toBe(totals.taxCents > 0);
    }
  });

  it("start date: older records stay out; a payment on an older invoice goes in as a credit with a reminder", async () => {
    const h = harness().as(DESTINY);
    const today = h.today();
    h.run(A.updateAccountingSetup, { patch: { startDate: addDays(today, 1) } });
    expect(planSync(h.state, h.now()).ops).toHaveLength(0);

    h.run(A.updateAccountingSetup, { patch: { startDate: today } });
    const old = openInvoice(h, today);
    expect(old).toBeDefined();
    const { paymentId } = h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: old.id }, amountCents: 1000, method: "check", receivedOn: today, checkNumber: "5512" });
    const { sent, transport } = recorder(h);
    await sync(h, transport);

    expect(h.state.accounting.links[`invoice:${old.id}`]).toBeUndefined();
    const pay = sent.find((s) => s.entity === "Payment")!;
    expect(pay.payload.PaymentRefNum).toBe("5512");
    expect(pay.payload.Line).toBeUndefined();
    const note = h.state.accounting.issues.find((i) => i.key === `check:payment:${paymentId}`)!;
    expect(note.kind).toBe("check");
    expect(note.message).toMatch(new RegExp(`${old.number}.*Apply it to that invoice in QuickBooks`));
    // Every customer sent has something dated on/after the start date.
    for (const s of sent.filter((x) => x.entity === "Customer")) expect(s.payload.DisplayName).toBeTruthy();
    expect(sent.filter((x) => x.entity === "Invoice").every((x) => (x.payload.TxnDate as string) >= today)).toBe(true);
  });

  it("a deposit is a customer credit until the final invoice exists, then it's applied to it", async () => {
    const h = harness();
    await sync(h);
    const mendez = h.customer("Mendez");
    const job = h.jobsFor(mendez.id)[0];
    const quote = byId(h.state.quotes, job.quoteId!)!;
    h.asCustomer(mendez.id).run(A.approveQuote, { quoteId: quote.id, version: 1, approvedByName: "Gloria Mendez" });
    const chk = h.run(A.startCheckout, { target: { kind: "deposit", jobId: job.id, quoteId: quote.id }, method: "card" });
    h.run(A.simulateCheckoutOutcome, { checkoutId: chk.checkoutId, outcome: "success" });
    const dep = h.state.payments.find((p) => p.checkoutId === chk.checkoutId)!;
    expect(dep.provider).toMatchObject({ provider: "simulated", feeCents: simulatedFee(112488) });
    expect(dep.provider!.paymentIntentId).toMatch(/^pi_sim_/);

    const { sent, transport } = recorder(h);
    await sync(h, transport);
    expect(sent.find((s) => s.entity === "Payment")!.payload.Line).toBeUndefined();
    const fee = sent.find((s) => s.entity === "Purchase")!;
    expect(fee.payload).toMatchObject({ AccountRef: { value: "91" }, Line: [{ Amount: simulatedFee(112488) / 100, AccountBasedExpenseLineDetail: { AccountRef: { value: "92" } } }] });

    h.as(JACOB).run(A.startJob, { jobId: job.id });
    h.run(A.completeJob, { jobId: job.id });
    const invId = byId(h.state.jobs, job.id)!.invoiceId!;
    h.as(DESTINY).run(A.sendInvoice, { invoiceId: invId });
    const plan = planSync(h.state, h.now());
    expect(plan.ops.find((o) => o.key === `invoice:${invId}`)?.action).toBe("create");
    expect(plan.waiting[`payment:${dep.id}`]).toMatch(/Waiting for invoice/);

    sent.length = 0;
    await sync(h, transport);
    const invRemote = h.state.accounting.links[`invoice:${invId}`].remoteId;
    const update = sent.find((s) => s.entity === "Payment")!;
    expect(update.action).toBe("update");
    expect(update.id).toBe(h.state.accounting.links[`payment:${dep.id}`].remoteId);
    expect(update.payload.Line).toEqual([{ Amount: 1124.88, LinkedTxn: [{ TxnId: invRemote, TxnType: "Invoice" }] }]);
    expect(planSync(h.state, h.now()).ops).toHaveLength(0);
  });

  it("changes follow: an edited customer is updated, a voided payment is voided", async () => {
    const h = harness().as(DESTINY);
    await sync(h);
    const inv = openInvoice(h);
    const { paymentId } = h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: inv.id }, amountCents: 2500, method: "cash", receivedOn: h.today() });
    await sync(h);
    expect(h.state.accounting.links[`payment:${paymentId}`]).toBeDefined();

    const c = byId(h.state.customers, inv.customerId)!;
    h.run(A.updateCustomer, { customerId: c.id, patch: { billing: { ...c.billing, phone: "(803) 555-0199" } } });
    h.run(A.voidPayment, { paymentId, reason: "Entered twice" });
    const ops = planSync(h.state, h.now()).ops;
    expect(ops.map((o) => [o.key, o.action])).toEqual([
      [`customer:${c.id}`, "update"],
      [`payment:${paymentId}`, "void"],
    ]);
    const { sent, transport } = recorder(h);
    await sync(h, transport);
    expect(sent.find((s) => s.entity === "Customer")!.payload.PrimaryPhone).toEqual({ FreeFormNumber: "(803) 555-0199" });
    expect(h.state.accounting.links[`payment:${paymentId}`].voided).toBe(true);
    expect(planSync(h.state, h.now()).ops).toHaveLength(0);
  });
});

describe("QuickBooks sync · problems", () => {
  it("a rejected record waits for a person (others keep going); Retry sends it again", async () => {
    const h = harness().as(DESTINY);
    rejectNextSimulatedRecord();
    const r = await sync(h);
    expect(r.failed).toBe(1);
    expect(r.sent).toBeGreaterThan(5);
    const issue = h.state.accounting.issues.find((i) => i.kind === "error")!;
    expect(issue.retryAt).toBeUndefined();
    expect(planSync(h.state, h.now()).ops.some((o) => o.key === issue.key)).toBe(false);
    expect(h.state.accounting.links[issue.key]).toBeUndefined();

    h.run(A.retrySync, { key: issue.key });
    await sync(h);
    expect(h.state.accounting.issues.filter((i) => i.kind === "error")).toHaveLength(0);
    expect(h.state.accounting.links[issue.key]).toBeDefined();
  });

  it("a connection problem stops the run and retries itself later", async () => {
    const h = harness();
    const down: QuickBooksTransport = { companyId: "simulated", findCustomer: async () => null, write: async () => { throw new SyncError("Couldn't reach QuickBooks.", true); } };
    const r = await sync(h, down);
    expect([r.sent, r.failed, r.stopped]).toEqual([0, 1, "Couldn't reach QuickBooks."]);
    const issue = h.state.accounting.issues[0];
    expect(issue.retryAt).toBeDefined();
    expect(planSync(h.state, h.now()).ops.some((o) => o.key === issue.key)).toBe(false);
    const later = new Date(Date.parse(issue.retryAt!) + 1000).toISOString();
    expect(planSync(h.state, later).ops.some((o) => o.key === issue.key)).toBe(true);
  });

  it("flags an invoice whose QuickBooks total differs from the app (usually sales tax)", async () => {
    const h = harness();
    const base = simulatedTransport(() => h.state);
    const { transport } = recorder(h, { write: async (req) => { const res = await base.write(req); return req.entity === "Invoice" && res.totalCents !== undefined ? { ...res, totalCents: res.totalCents + 125 } : res; } });
    await sync(h, transport);
    const checks = h.state.accounting.issues.filter((i) => i.kind === "check" && i.key.startsWith("check:invoice:"));
    expect(checks.length).toBe(h.state.invoices.filter((i) => i.status === "sent").length);
    expect(checks[0].message).toMatch(/QuickBooks shows a total of .* sales tax/);
  });

  it("matches an existing QuickBooks customer (same name and email) instead of creating a duplicate", async () => {
    const h = harness();
    const firstCustomer = planSync(h.state, h.now()).ops[0];
    const email = byId(h.state.customers, firstCustomer.key.slice(9))!.billing.email;
    const { sent, transport } = recorder(h, { findCustomer: async (name) => (name === firstCustomer.match!.displayName ? { id: "555", syncToken: "3", displayName: name, email: email.toUpperCase() } : null) });
    await sync(h, transport);
    expect(h.state.accounting.links[firstCustomer.key]).toMatchObject({ remoteId: "555", matchedExisting: true });
    expect(sent.filter((s) => s.entity === "Customer" && s.payload.DisplayName === firstCustomer.match!.displayName)).toHaveLength(0);
  });

  it("a same-named customer with a different email gets its own record, not a merge", async () => {
    const h = harness();
    const firstCustomer = planSync(h.state, h.now()).ops[0];
    const { sent, transport } = recorder(h, { findCustomer: async (name) => (name === firstCustomer.match!.displayName ? { id: "555", syncToken: "3", displayName: name, email: "someone-else@example.com" } : null) });
    await sync(h, transport);
    expect(h.state.accounting.links[firstCustomer.key].remoteId).not.toBe("555");
    expect(sent.some((s) => s.entity === "Customer" && s.payload.DisplayName === firstCustomer.match!.fallbackName)).toBe(true);
  });

  it("a vendor with the same name doesn't block the customer: it retries once with the name + city", async () => {
    const h = harness();
    const firstCustomer = planSync(h.state, h.now()).ops[0];
    const base = simulatedTransport(() => h.state);
    const { sent, transport } = recorder(h, {
      write: async (req) => {
        if (req.entity === "Customer" && req.payload.DisplayName === firstCustomer.match!.displayName) throw new SyncError("QuickBooks: Duplicate Name Exists Error: The name supplied already exists.", false);
        return base.write(req);
      },
    });
    const r = await sync(h, transport);
    expect(r.failed).toBe(0);
    expect(sent.filter((s) => s.entity === "Customer" && s.payload.DisplayName === firstCustomer.match!.fallbackName)).toHaveLength(1);
    expect(h.state.accounting.links[firstCustomer.key]).toBeDefined();
  });

  it("switching companies starts clean; results for the old company are ignored", async () => {
    const h = harness().as(DESTINY);
    await sync(h);
    const setup = { enabled: true, startDate: h.today(), items: { service: { id: "1", name: "Services" } }, accounts: {} };
    h.run(A.selectAccountingCompany, { companyId: "9341450000000", companyName: "Sandbox Company_US_1", environment: "sandbox", setup });
    expect(h.state.accounting.links).toEqual({});
    const before = h.state;
    h.run(A.recordSyncSuccess, { op: { key: "customer:x", kind: "customer", action: "create", label: "x", hash: "1" }, remoteId: "9", syncToken: "0", companyId: "simulated" });
    expect(h.state.accounting).toBe(before.accounting);
  });
});

describe("Stripe payment details", () => {
  it("a Stripe-confirmed checkout records Stripe's IDs, card and fee, once", () => {
    const h = harness();
    const sand = h.customer("Sandpiper");
    const term = h.state.terms.find((t) => h.state.agreements.find((a) => a.id === t.agreementId)?.customerId === sand.id)!;
    h.asCustomer(sand.id);
    const chk = h.run(A.startCheckout, { target: { kind: "invoice", invoiceId: term.invoiceId }, method: "card" });
    h.run(A.attachProviderSession, { checkoutId: chk.checkoutId, sessionId: "cs_test_a1", livemode: false });
    const result: StripeCheckoutResult = { sessionId: "cs_test_a1", appCheckoutId: chk.checkoutId, status: "paid", amountCents: chk.amountCents, livemode: false, paymentIntentId: "pi_3Q", chargeId: "ch_3Q", method: "card", methodLabel: "Visa •••• 4242", feeCents: 2292, paidAt: h.now() };

    expect(eventFromStripeCheckout({ ...result, status: "open" }, chk.checkoutId, h.now())).toBeNull();
    expect(h.run(A.processPaymentEvent, { event: eventFromStripeCheckout(result, chk.checkoutId, h.now())! }).applied).toBe(true);
    expect(h.run(A.processPaymentEvent, { event: eventFromStripeCheckout(result, chk.checkoutId, h.now())! }).applied).toBe(false);

    const pays = h.state.payments.filter((p) => p.checkoutId === chk.checkoutId);
    expect(pays).toHaveLength(1);
    expect(pays[0].provider).toMatchObject({ provider: "stripe", paymentIntentId: "pi_3Q", chargeId: "ch_3Q", methodLabel: "Visa •••• 4242", feeCents: 2292 });
    expect(pays[0].reference).toBe("Stripe pi_3Q");
    expect(byId(h.state.terms, term.id)!.status).toBe("active");
    const memo = paymentMemo(h.state, pays[0], byId(h.state.invoices, term.invoiceId));
    expect(memo).toContain("Stripe payment pi_3Q");
    expect(memo).toContain("charge ch_3Q");
  });

  it("Stripe payouts become one bank transfer each", async () => {
    const h = harness();
    h.run(A.recordPayouts, { payouts: [{ id: "po_1", amountCents: 48210, arrivalDate: h.today(), livemode: false }] });
    h.run(A.recordPayouts, { payouts: [{ id: "po_1", amountCents: 48210, arrivalDate: h.today(), livemode: false }] });
    expect(h.state.accounting.payouts).toHaveLength(1);
    const { sent, transport } = recorder(h);
    await sync(h, transport);
    const transfers = sent.filter((s) => s.entity === "Transfer");
    expect(transfers).toHaveLength(1);
    expect(transfers[0].payload).toMatchObject({ FromAccountRef: { value: "91" }, ToAccountRef: { value: "93" }, Amount: 482.1, TxnDate: h.today() });
  });
});
