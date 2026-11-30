// Invoices and quotes.
//
// - Completing a job puts it in Ready to invoice with a connected *draft* invoice. Nothing is
//   emailed until an owner reviews it and presses Send.
// - Materials flow into the draft without duplicates; owners choose billable vs included.
// - Quotes are versioned. The approved version is a snapshot that later edits can't overwrite.
// - Quotes are valid for 30 days from issue. Expired quotes must be reissued by an owner.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { DepositRule, ID, Invoice, InvoiceKind, Job, JobMaterial, LineItem, Quote, QuoteVersion } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { approvedVersion, computeTotals, currentVersion, isQuoteExpired, quoteExpiry, summarizeInvoice } from "../../domain/billing";
import { deliveriesFor, jacob } from "../../domain/reminders";
import { fmtDate } from "../../domain/time";
import { fmtMoney } from "../../domain/money";
import { ActionError, nextNumber, replace, requireCustomerSession, today, withActivity, type Ctx } from "./common";

export interface LineInput {
  catalogItemId?: ID;
  description?: string;
  unit?: string;
  quantity: number;
  unitPriceCents?: number;
  taxable?: boolean;
  billable?: boolean;
}

export function taxRate(state: AppState): number {
  return state.settings.tax.enabled ? state.settings.tax.ratePct : 0;
}

export function buildLine(state: AppState, input: LineInput, source: LineItem["source"], ctx: Ctx): LineItem {
  const cat = input.catalogItemId ? byId(state.catalog, input.catalogItemId) : undefined;
  if (input.catalogItemId && !cat) throw new ActionError("Catalog item not found.");
  const description = (input.description ?? cat?.name ?? "").trim();
  if (!description) throw new ActionError("Each line needs a description.");
  if (!(input.quantity > 0)) throw new ActionError("Quantity must be more than 0.");
  const unitPriceCents = input.unitPriceCents ?? cat?.priceCents ?? 0;
  if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0) throw new ActionError("Enter a valid price.");
  return {
    id: ctx.id("li"),
    catalogItemId: cat?.id,
    description,
    unit: input.unit ?? cat?.unit ?? "each",
    quantity: input.quantity,
    unitPriceCents,
    taxable: input.taxable ?? cat?.taxable ?? false,
    billable: input.billable ?? true,
    source,
  };
}

/** Materials on a job with an approved fixed price (onsite approval, approved quote, agreement) start as "included". */
export function materialsBillableByDefault(job: Job): boolean {
  if (job.agreement) return false;
  if (job.kind === "installation") return false;
  if (job.kind === "repair" && job.approval) return false;
  return true;
}

function materialLine(m: JobMaterial, billable: boolean, ctx: Ctx): LineItem {
  return { id: ctx.id("li"), catalogItemId: m.catalogItemId, description: m.name, unit: m.unit, quantity: m.quantity, unitPriceCents: m.unitPriceCents, taxable: m.taxable, billable, source: "material", jobMaterialId: m.id };
}

export function createInvoiceRecord(state: AppState, input: { kind: InvoiceKind; customerId: ID; propertyId: ID; jobId?: ID; agreementTermId?: ID; lineItems: LineItem[] }, ctx: Ctx): { state: AppState; invoice: Invoice } {
  const numbered = nextNumber(state, "invoice");
  const invoice: Invoice = {
    id: ctx.id("inv"),
    number: `INV-${numbered.n}`,
    kind: input.kind,
    customerId: input.customerId,
    propertyId: input.propertyId,
    jobId: input.jobId,
    agreementTermId: input.agreementTermId,
    lineItems: input.lineItems,
    taxRatePct: taxRate(state),
    status: "draft",
    note: "",
    createdAt: ctx.now,
  };
  return { state: { ...numbered.state, invoices: [...numbered.state.invoices, invoice] }, invoice };
}

/** Keep a draft invoice's material lines matching the job's materials — no duplicates. */
export function syncDraftInvoice(state: AppState, jobId: ID, ctx: Ctx): AppState {
  const job = byId(state.jobs, jobId);
  if (!job?.invoiceId) return state;
  const inv = byId(state.invoices, job.invoiceId);
  if (!inv) return state;
  if (inv.status !== "draft") {
    const lines = inv.lineItems.filter((l) => l.jobMaterialId);
    const differs = lines.length !== job.materials.length || job.materials.some((m) => !lines.some((l) => l.jobMaterialId === m.id && l.quantity === m.quantity));
    return differs && !inv.staleMaterials ? { ...state, invoices: replace(state.invoices, inv.id, { staleMaterials: true }) } : state;
  }
  const materialIds = new Set(job.materials.map((m) => m.id));
  const kept = inv.lineItems
    .filter((l) => !l.jobMaterialId || materialIds.has(l.jobMaterialId))
    .map((l) => {
      const m = l.jobMaterialId ? job.materials.find((x) => x.id === l.jobMaterialId) : undefined;
      return m && m.quantity !== l.quantity ? { ...l, quantity: m.quantity } : l;
    });
  const billable = materialsBillableByDefault(job);
  const added = job.materials.filter((m) => !kept.some((l) => l.jobMaterialId === m.id)).map((m) => materialLine(m, billable, ctx));
  return { ...state, invoices: replace(state.invoices, inv.id, { lineItems: [...kept, ...added] }) };
}

/** Create the job's connected draft invoice (once), or sync the existing draft. */
export function ensureDraftInvoice(state: AppState, jobId: ID, ctx: Ctx): { state: AppState; invoiceId: ID } {
  const job = byId(state.jobs, jobId);
  if (!job) throw new ActionError("Job not found.");
  if (job.invoiceId && byId(state.invoices, job.invoiceId)) {
    return { state: syncDraftInvoice(state, jobId, ctx), invoiceId: job.invoiceId };
  }
  const lines: LineItem[] = [];
  if (job.kind === "repair" && job.approval) {
    lines.push({ id: ctx.id("li"), description: `Repair: ${job.approval.workDescription}`, unit: "job", quantity: 1, unitPriceCents: job.approval.amountCents, taxable: false, billable: true, source: "approval" });
  }
  if (job.kind === "installation" && job.quoteId) {
    const q = byId(state.quotes, job.quoteId);
    const appr = q && approvedVersion(q);
    if (appr) lines.push(...appr.lineItems.map((l) => ({ ...l, id: ctx.id("li"), source: "quote" as const })));
  }
  if (job.kind === "maintenance") {
    if (job.agreement) {
      const agreement = byId(state.agreements, job.agreement.agreementId);
      lines.push({ id: ctx.id("li"), description: `Maintenance visit ${job.agreement.visitNumber} of 2 — covered by agreement ${agreement?.number ?? ""}`.trim(), unit: "visit", quantity: 1, unitPriceCents: 0, taxable: false, billable: false, source: "agreement" });
    } else {
      const svc = state.catalog.find((c) => c.kind === "service" && /maintenance/i.test(c.name) && !c.archived);
      if (svc) lines.push(buildLine(state, { catalogItemId: svc.id, quantity: Math.max(1, job.systemIds.length) }, "catalog", ctx));
    }
  }
  const billable = materialsBillableByDefault(job);
  lines.push(...job.materials.map((m) => materialLine(m, billable, ctx)));
  const kind: InvoiceKind = job.kind;
  const created = createInvoiceRecord(state, { kind, customerId: job.customerId, propertyId: job.propertyId, jobId: job.id, lineItems: lines }, ctx);
  return { state: { ...created.state, jobs: replace(created.state.jobs, job.id, { invoiceId: created.invoice.id }) }, invoiceId: created.invoice.id };
}

function draftInvoice(state: AppState, invoiceId: ID): Invoice {
  const inv = byId(state.invoices, invoiceId);
  if (!inv) throw new ActionError("Invoice not found.");
  if (inv.status !== "draft") throw new ActionError("This invoice was already sent. Its lines can't be changed.");
  if (inv.kind === "agreement") throw new ActionError("Agreement invoices are generated from the agreement.");
  return inv;
}

export function updateInvoiceLine(state: AppState, input: { invoiceId: ID; lineId: ID; patch: Partial<Pick<LineItem, "description" | "quantity" | "unitPriceCents" | "billable" | "taxable">> }) {
  requireCap(state, "manage-billing");
  const inv = draftInvoice(state, input.invoiceId);
  if (input.patch.quantity !== undefined && !(input.patch.quantity > 0)) throw new ActionError("Quantity must be more than 0.");
  if (input.patch.unitPriceCents !== undefined && (!Number.isInteger(input.patch.unitPriceCents) || input.patch.unitPriceCents < 0)) throw new ActionError("Enter a valid price.");
  return { ...state, invoices: replace(state.invoices, inv.id, { lineItems: inv.lineItems.map((l) => (l.id === input.lineId ? { ...l, ...input.patch } : l)) }) };
}

export function addInvoiceLine(state: AppState, input: { invoiceId: ID; line: LineInput }, ctx: Ctx) {
  requireCap(state, "manage-billing");
  const inv = draftInvoice(state, input.invoiceId);
  const line = buildLine(state, input.line, input.line.catalogItemId ? "catalog" : "manual", ctx);
  return { ...state, invoices: replace(state.invoices, inv.id, { lineItems: [...inv.lineItems, line] }) };
}

export function removeInvoiceLine(state: AppState, input: { invoiceId: ID; lineId: ID }) {
  requireCap(state, "manage-billing");
  const inv = draftInvoice(state, input.invoiceId);
  const line = inv.lineItems.find((l) => l.id === input.lineId);
  if (line?.jobMaterialId) throw new ActionError("This line comes from the job's materials. Mark it Included instead, or remove the material from the job.");
  return { ...state, invoices: replace(state.invoices, inv.id, { lineItems: inv.lineItems.filter((l) => l.id !== input.lineId) }) };
}

export function setInvoiceNote(state: AppState, input: { invoiceId: ID; note: string }) {
  requireCap(state, "manage-billing");
  const inv = draftInvoice(state, input.invoiceId);
  return { ...state, invoices: replace(state.invoices, inv.id, { note: input.note }) };
}

export function createDraftForJob(state: AppState, input: { jobId: ID }, ctx: Ctx) {
  requireCap(state, "manage-billing");
  const r = ensureDraftInvoice(state, input.jobId, ctx);
  return { state: r.state, result: { invoiceId: r.invoiceId } };
}

/** Explicit owner action. Sends a simulated email with the PDF attached + a portal/payment link, and a text with the link. */
export function sendInvoice(state: AppState, input: { invoiceId: ID }, ctx: Ctx) {
  const user = requireCap(state, "manage-billing");
  const inv = byId(state.invoices, input.invoiceId);
  if (!inv) throw new ActionError("Invoice not found.");
  if (inv.status === "void") throw new ActionError("This invoice is void.");
  const totals = computeTotals(inv.lineItems, inv.taxRatePct);
  if (totals.totalCents <= 0) throw new ActionError("This invoice totals $0. Close the job as no charge instead of sending it.");
  const customer = byId(state.customers, inv.customerId)!;
  const firstSend = inv.status === "draft";
  const issuedOn = inv.issuedOn ?? today(ctx);
  let next: AppState = {
    ...state,
    invoices: replace(state.invoices, inv.id, { status: "sent", issuedOn, dueOn: inv.dueOn ?? issuedOn, sentAt: ctx.now, sentBy: user.id, staleMaterials: false }),
  };
  if (inv.jobId) next = { ...next, jobs: replace(next.jobs, inv.jobId, { billing: "invoiced" }) };
  const summary = summarizeInvoice(byId(next.invoices, inv.id)!, next.payments, today(ctx));
  const isAgreement = inv.kind === "agreement";
  const link = `/portal/${customer.portalToken}/invoices/${inv.id}`;
  const notes = deliveriesFor(
    next,
    { kind: "customer", id: customer.id, name: customer.name },
    {
      kind: isAgreement ? "payment-request" : "invoice",
      subject: isAgreement ? `Payment request ${inv.number}: maintenance agreement` : `Invoice ${inv.number} from Hoffman HVAC`,
      body: `${isAgreement ? "Your maintenance agreement is ready." : "Thank you for choosing Hoffman HVAC."} Amount due: ${fmtMoney(summary.balanceCents)}, due on receipt (${fmtDate(issuedOn, { year: true })}). View and pay in your portal.${isAgreement ? "" : " The invoice PDF is attached."}`,
      smsBody: `Amount due: ${fmtMoney(summary.balanceCents)}, due on receipt. View the invoice and pay with your private portal link.`,
      link,
      attachment: isAgreement ? undefined : { name: `${inv.number}.pdf`, invoiceId: inv.id },
    },
    ctx.now,
    ctx.id
  );
  next = { ...next, notifications: [...notes, ...next.notifications] };
  next = withActivity(next, ctx, `${firstSend ? "sent" : "re-sent"} invoice ${inv.number} (${fmtMoney(summary.balanceCents)} due)`, { invoiceId: inv.id, customerId: customer.id, jobId: inv.jobId });
  return { state: next, result: { notificationIds: notes.map((n) => n.id) } };
}

/** Close a completed job without sending an invoice (e.g. agreement visit with nothing billable). */
export function closeWithoutInvoice(state: AppState, input: { jobId: ID; reason: string }, ctx: Ctx) {
  requireCap(state, "manage-billing");
  const job = byId(state.jobs, input.jobId);
  if (!job) throw new ActionError("Job not found.");
  if (!input.reason.trim()) throw new ActionError("Add a short reason.");
  let next = { ...state, jobs: replace(state.jobs, job.id, { billing: job.agreement ? ("covered" as const) : ("no-charge" as const) }) };
  if (job.invoiceId) {
    const inv = byId(next.invoices, job.invoiceId);
    if (inv?.status === "draft") next = { ...next, invoices: replace(next.invoices, inv.id, { status: "void", note: `Closed without invoice: ${input.reason.trim()}` }) };
  }
  return withActivity(next, ctx, `closed job #${job.number} without an invoice: ${input.reason.trim()}`, { jobId: job.id, customerId: job.customerId });
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------
function validateDeposit(rule: DepositRule) {
  if (rule.type === "percent" && !(rule.percent > 0 && rule.percent <= 100)) throw new ActionError("Deposit percent must be between 1 and 100.");
  if (rule.type === "amount" && !(Number.isInteger(rule.amountCents) && rule.amountCents > 0)) throw new ActionError("Enter a deposit amount.");
}

export function createQuote(state: AppState, input: { jobId: ID; title?: string; lineItems: LineInput[]; deposit: DepositRule; notes?: string }, ctx: Ctx) {
  const user = requireCap(state, "manage-quotes");
  const job = byId(state.jobs, input.jobId);
  if (!job) throw new ActionError("Job not found.");
  if (job.quoteId) throw new ActionError("This job already has a quote. Revise it instead of starting another.");
  validateDeposit(input.deposit);
  const numbered = nextNumber(state, "quote");
  const version: QuoteVersion = {
    version: 1,
    lineItems: input.lineItems.map((l) => buildLine(state, l, "quote", ctx)),
    deposit: input.deposit,
    taxRatePct: taxRate(state),
    notes: input.notes?.trim() ?? "",
    status: "draft",
    createdAt: ctx.now,
    createdBy: user.id,
  };
  const quote: Quote = { id: ctx.id("quo"), number: `Q-${numbered.n}`, jobId: job.id, customerId: job.customerId, propertyId: job.propertyId, title: input.title?.trim() || job.title, versions: [version], createdAt: ctx.now };
  let next: AppState = { ...numbered.state, quotes: [...numbered.state.quotes, quote], jobs: replace(numbered.state.jobs, job.id, { quoteId: quote.id }) };
  next = withActivity(next, ctx, `drafted quote ${quote.number}`, { quoteId: quote.id, jobId: job.id, customerId: job.customerId });
  return { state: next, result: { quoteId: quote.id } };
}

function withCurrentVersion(q: Quote, patch: Partial<QuoteVersion>): Quote {
  const versions = [...q.versions];
  versions[versions.length - 1] = { ...versions[versions.length - 1], ...patch };
  return { ...q, versions };
}

export function updateQuoteDraft(state: AppState, input: { quoteId: ID; title?: string; lineItems?: LineInput[]; deposit?: DepositRule; notes?: string }, ctx: Ctx) {
  requireCap(state, "manage-quotes");
  const q = byId(state.quotes, input.quoteId);
  if (!q) throw new ActionError("Quote not found.");
  const cur = currentVersion(q);
  if (cur.status !== "draft") throw new ActionError("Only a draft can be edited. Start a revision to change a sent or approved quote.");
  if (input.deposit) validateDeposit(input.deposit);
  const updated = withCurrentVersion(
    { ...q, title: input.title?.trim() || q.title },
    {
      lineItems: input.lineItems ? input.lineItems.map((l) => buildLine(state, l, "quote", ctx)) : cur.lineItems,
      deposit: input.deposit ?? cur.deposit,
      notes: input.notes ?? cur.notes,
      taxRatePct: taxRate(state),
    }
  );
  return { ...state, quotes: replace(state.quotes, q.id, updated) };
}

function notifyQuote(state: AppState, q: Quote, v: QuoteVersion, ctx: Ctx, reissue: boolean): AppState {
  const customer = byId(state.customers, q.customerId)!;
  const totals = computeTotals(v.lineItems, v.taxRatePct);
  const notes = deliveriesFor(
    state,
    { kind: "customer", id: customer.id, name: customer.name },
    {
      kind: "quote",
      subject: `${reissue ? "Updated quote" : "Quote"} ${q.number} from Hoffman HVAC`,
      body: `${q.title}: ${fmtMoney(totals.totalCents)}. Valid through ${fmtDate(v.expiresOn, { year: true })}. Review and tap Approve in your portal — no signature needed.`,
      link: `/portal/${customer.portalToken}/quotes/${q.id}`,
    },
    ctx.now,
    ctx.id
  );
  return { ...state, notifications: [...notes, ...state.notifications] };
}

export function sendQuote(state: AppState, input: { quoteId: ID }, ctx: Ctx) {
  requireCap(state, "manage-quotes");
  const q = byId(state.quotes, input.quoteId);
  if (!q) throw new ActionError("Quote not found.");
  const cur = currentVersion(q);
  if (cur.status !== "draft") throw new ActionError("This version was already sent.");
  if (cur.lineItems.length === 0) throw new ActionError("Add at least one line before sending.");
  const issuedOn = today(ctx);
  const expiresOn = quoteExpiry(issuedOn, state.settings.quotes.validDays);
  const versions = q.versions.map((v, i) =>
    i === q.versions.length - 1
      ? { ...v, status: "sent" as const, issuedOn, expiresOn, sentAt: ctx.now }
      : v.status === "sent"
        ? { ...v, status: "superseded" as const, supersededReason: `Replaced by version ${cur.version}` }
        : v
  );
  const updated = { ...q, versions };
  let next = { ...state, quotes: replace(state.quotes, q.id, updated) };
  next = notifyQuote(next, updated, currentVersion(updated), ctx, cur.version > 1);
  return withActivity(next, ctx, `sent quote ${q.number} v${cur.version} (valid through ${fmtDate(expiresOn)})`, { quoteId: q.id, customerId: q.customerId, jobId: q.jobId });
}

/** Start a new draft version. The approved/sent version stays exactly as the customer saw it. */
export function reviseQuote(state: AppState, input: { quoteId: ID }, ctx: Ctx) {
  const user = requireCap(state, "manage-quotes");
  const q = byId(state.quotes, input.quoteId);
  if (!q) throw new ActionError("Quote not found.");
  const cur = currentVersion(q);
  if (cur.status === "draft") return state;
  const draft: QuoteVersion = { ...cur, version: cur.version + 1, lineItems: cur.lineItems.map((l) => ({ ...l, id: ctx.id("li") })), status: "draft", issuedOn: undefined, expiresOn: undefined, sentAt: undefined, approvedAt: undefined, approvedByName: undefined, approvedTotalCents: undefined, createdAt: ctx.now, createdBy: user.id, supersededReason: undefined };
  return { ...state, quotes: replace(state.quotes, q.id, { ...q, versions: [...q.versions, draft] }) };
}

export function discardQuoteDraft(state: AppState, input: { quoteId: ID }) {
  requireCap(state, "manage-quotes");
  const q = byId(state.quotes, input.quoteId);
  if (!q || q.versions.length < 2 || currentVersion(q).status !== "draft") throw new ActionError("There's no revision to discard.");
  return { ...state, quotes: replace(state.quotes, q.id, { ...q, versions: q.versions.slice(0, -1) }) };
}

/** Owner reissues an expired (or outstanding) quote: same content, new issue date and a fresh 30-day expiration. */
export function reissueQuote(state: AppState, input: { quoteId: ID }, ctx: Ctx) {
  const user = requireCap(state, "manage-quotes");
  const q = byId(state.quotes, input.quoteId);
  if (!q) throw new ActionError("Quote not found.");
  const cur = currentVersion(q);
  if (cur.status !== "sent") throw new ActionError("Only a sent, unapproved quote can be reissued.");
  const issuedOn = today(ctx);
  const expired = isQuoteExpired(cur, issuedOn);
  const fresh: QuoteVersion = { ...cur, version: cur.version + 1, lineItems: cur.lineItems.map((l) => ({ ...l, id: ctx.id("li") })), status: "sent", issuedOn, expiresOn: quoteExpiry(issuedOn, state.settings.quotes.validDays), sentAt: ctx.now, createdAt: ctx.now, createdBy: user.id };
  const versions = [...q.versions.slice(0, -1), { ...cur, status: "superseded" as const, supersededReason: expired ? `Expired ${fmtDate(cur.expiresOn)}; reissued` : "Reissued" }, fresh];
  const updated = { ...q, versions };
  let next = { ...state, quotes: replace(state.quotes, q.id, updated) };
  next = notifyQuote(next, updated, fresh, ctx, true);
  return withActivity(next, ctx, `reissued quote ${q.number} as v${fresh.version}, valid through ${fmtDate(fresh.expiresOn)}`, { quoteId: q.id, customerId: q.customerId, jobId: q.jobId });
}

/** Customer taps Approve in the portal. No signature. Records version, amount and time. */
export function approveQuote(state: AppState, input: { quoteId: ID; version: number; approvedByName: string }, ctx: Ctx) {
  const q = byId(state.quotes, input.quoteId);
  if (!q) throw new ActionError("Quote not found.");
  requireCustomerSession(state, q.customerId);
  const cur = currentVersion(q);
  if (cur.version !== input.version) throw new ActionError("This quote was updated. Please review the latest version.");
  if (cur.status === "approved") return state; // repeat-safe
  if (cur.status !== "sent") throw new ActionError("This quote isn't open for approval.");
  if (isQuoteExpired(cur, today(ctx))) throw new ActionError(`This quote expired on ${fmtDate(cur.expiresOn, { year: true })}. Ask Hoffman HVAC to reissue it.`);
  const totals = computeTotals(cur.lineItems, cur.taxRatePct);
  const versions = q.versions.map((v, i) =>
    i === q.versions.length - 1
      ? { ...v, status: "approved" as const, approvedAt: ctx.now, approvedByName: input.approvedByName.trim() || byId(state.customers, q.customerId)!.name, approvedTotalCents: totals.totalCents }
      : v.status === "approved"
        ? { ...v, status: "superseded" as const, supersededReason: `Replaced by approved version ${cur.version}` }
        : v
  );
  let next = { ...state, quotes: replace(state.quotes, q.id, { ...q, versions }) };
  const boss = jacob(next);
  const notes = deliveriesFor(next, { kind: "staff", id: boss.id, name: boss.name }, { kind: "quote", subject: `Quote ${q.number} approved`, body: `${byId(state.customers, q.customerId)!.name} approved ${q.title} (v${cur.version}, ${fmtMoney(totals.totalCents)}) in the portal.` }, ctx.now, ctx.id);
  next = { ...next, notifications: [...notes, ...next.notifications] };
  return withActivity(next, ctx, `approved quote ${q.number} v${cur.version} for ${fmtMoney(totals.totalCents)}`, { quoteId: q.id, customerId: q.customerId, jobId: q.jobId });
}
