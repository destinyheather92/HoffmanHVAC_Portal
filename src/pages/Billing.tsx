import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import { byId } from "../domain/state";
import { computeTotals, currentVersion, INVOICE_STATUS_LABEL, PAYMENT_METHOD_LABEL, quoteState, summarizeInvoice, type InvoiceStatus } from "../domain/billing";
import { fmtDate, fmtInstant, relativeDay } from "../domain/time";
import { fmtMoney } from "../domain/money";
import { agreementSummary, depositsAwaiting, readyToInvoice } from "../data/selectors";
import { Button, Callout, Chip, Empty, PageHeader, Panel, Segmented, Tabs } from "../ui/components";
import type { Tone } from "../data/selectors";
import { ProviderLine, SyncBadge } from "../components/AccountingBadges";
import { planSync } from "../domain/accounting";

const statusTone = (s: InvoiceStatus): Tone => (s === "paid" ? "ok" : s === "overdue" ? "bad" : s === "partial" || s === "sent" ? "warn" : undefined);

export default function Billing() {
  const { tab = "ready" } = useParams();
  const { state, today } = useDemo();
  const ready = readyToInvoice(state);
  const deposits = depositsAwaiting(state);
  const summaries = state.invoices.filter((i) => i.status !== "void").map((i) => ({ i, s: summarizeInvoice(i, state.payments, today, state.settings.invoices.overdueAfterDays) }));
  const owed = summaries.filter((x) => x.i.status === "sent").reduce((a, x) => a + Math.max(0, x.s.balanceCents), 0);

  return (
    <div className="stack">
      <PageHeader title="Billing" sub={<>Open balances {fmtMoney(owed)} · {ready.length} ready to invoice · {deposits.length} deposit{deposits.length === 1 ? "" : "s"} awaiting payment</>} />
      {state.accounting.issues.some((i) => i.kind === "error") && (
        <Callout tone="bad" title={`QuickBooks: ${state.accounting.issues.filter((i) => i.kind === "error").length} record(s) weren't accepted`} action={<Button size="sm" to="/settings/integrations">Review</Button>}>
          They're waiting in Settings → Integrations → Needs attention. Everything else keeps syncing.
        </Callout>
      )}
      <Tabs
        tabs={[
          { to: "/billing", end: true, label: "Ready to invoice", badge: ready.length },
          { to: "/billing/invoices", label: "Invoices" },
          { to: "/billing/quotes", label: "Quotes" },
          { to: "/billing/agreements", label: "Agreements" },
          { to: "/billing/payments", label: "Payments" },
        ]}
      />
      {tab === "ready" && <ReadyTab />}
      {tab === "invoices" && <InvoicesTab rows={summaries} />}
      {tab === "quotes" && <QuotesTab />}
      {tab === "agreements" && <AgreementsTab />}
      {tab === "payments" && <PaymentsTab />}
    </div>
  );
}

function ReadyTab() {
  const { state } = useDemo();
  const ready = readyToInvoice(state);
  const deposits = depositsAwaiting(state);
  return (
    <div className="stack">
      <Panel title="Completed jobs to review" sub="Check prices and materials, choose customer-facing photos, then send. Nothing is emailed automatically." flush>
        {ready.length === 0 ? (
          <Empty title="All caught up">Completed jobs land here for review.</Empty>
        ) : (
          <ul className="list">
            {ready.map((j) => {
              const inv = j.invoiceId ? byId(state.invoices, j.invoiceId) : undefined;
              const photos = state.photos.filter((p) => p.jobId === j.id);
              return (
                <li key={j.id}>
                  <Link to={inv ? `/invoices/${inv.id}` : `/jobs/${j.id}`} className="list-item">
                    <div className="grow">
                      <div className="list-title">{byId(state.customers, j.customerId)?.name} · #{j.number} {j.title}</div>
                      <div className="list-sub">Completed {fmtInstant(j.completedAt, { weekday: true })} by {byId(state.users, j.completedBy ?? "")?.name} · {j.materials.length} material{j.materials.length === 1 ? "" : "s"} · {photos.length} photo{photos.length === 1 ? "" : "s"}</div>
                    </div>
                    {inv && <strong className="num">{fmtMoney(computeTotals(inv.lineItems, inv.taxRatePct).totalCents)}</strong>}
                    <Button size="sm" variant="primary" iconRight={faArrowRight}>Review</Button>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      {deposits.length > 0 && (
        <Panel title="Deposits awaiting payment" flush>
          <ul className="list">
            {deposits.map(({ job, d }) => (
              <li key={job.id}>
                <Link to={`/jobs/${job.id}`} className="list-item">
                  <div className="grow">
                    <div className="list-title">{byId(state.customers, job.customerId)?.name} · {job.title}</div>
                    <div className="list-sub">{d.quote.number} approved · {fmtMoney(d.paid)} of {fmtMoney(d.required)} received</div>
                  </div>
                  <Chip tone="warn">Deposit pending</Chip>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function InvoicesTab({ rows }: { rows: { i: ReturnType<typeof useDemo>["state"]["invoices"][number]; s: ReturnType<typeof summarizeInvoice> }[] }) {
  const { state } = useDemo();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"open" | InvoiceStatus | "all">("open");
  const count = (f: string) => rows.filter((r) => (f === "open" ? r.i.status === "sent" && r.s.balanceCents > 0 : f === "all" ? true : r.s.status === f)).length;
  const shown = rows.filter((r) => (filter === "open" ? r.i.status === "sent" && r.s.balanceCents > 0 : filter === "all" ? true : r.s.status === filter)).sort((a, b) => (b.i.issuedOn ?? b.i.createdAt).localeCompare(a.i.issuedOn ?? a.i.createdAt));
  return (
    <div className="stack-sm">
      <Segmented
        label="Filter invoices"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "open", label: "Unpaid", count: count("open") },
          { value: "draft", label: "Draft", count: count("draft") },
          { value: "partial", label: "Partially paid", count: count("partial") },
          { value: "overdue", label: "Overdue", count: count("overdue") },
          { value: "paid", label: "Paid", count: count("paid") },
          { value: "all", label: "All", count: count("all") },
        ]}
      />
      <Panel flush>
        {shown.length === 0 ? (
          <Empty title="No invoices here" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Issued</th>
                  <th className="r">Total</th>
                  <th className="r">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ i, s }) => (
                  <tr key={i.id} className="clickable" onClick={() => navigate(`/invoices/${i.id}`)}>
                    <td><Link className="strong" to={`/invoices/${i.id}`}>{i.number}</Link><div className="muted small">{i.kind}</div></td>
                    <td>{byId(state.customers, i.customerId)?.name}</td>
                    <td>{i.issuedOn ? fmtDate(i.issuedOn, { year: true }) : "—"}</td>
                    <td className="r">{fmtMoney(s.totalCents)}</td>
                    <td className="r strong">{fmtMoney(Math.max(0, s.balanceCents))}</td>
                    <td><Chip tone={statusTone(s.status)}>{INVOICE_STATUS_LABEL[s.status]}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="muted small">Invoices are due on receipt. They show as Overdue after {state.settings.invoices.overdueAfterDays} days unpaid (proposed default — Settings → Payments & tax).</p>
    </div>
  );
}

function QuotesTab() {
  const { state, today } = useDemo();
  const navigate = useNavigate();
  const quotes = [...state.quotes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <Panel flush sub="Valid 30 days from issue. Expired quotes must be reissued by an owner.">
      {quotes.length === 0 ? (
        <Empty title="No quotes yet">Create one from an installation job.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Quote</th>
                <th>Customer</th>
                <th className="r">Total</th>
                <th>Expires</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => {
                const v = currentVersion(q);
                const st = quoteState(q, today);
                return (
                  <tr key={q.id} className="clickable" onClick={() => navigate(`/quotes/${q.id}`)}>
                    <td><span className="strong">{q.number}</span> v{v.version}<div className="muted small">{q.title}</div></td>
                    <td>{byId(state.customers, q.customerId)?.name}</td>
                    <td className="r">{fmtMoney(computeTotals(v.lineItems, v.taxRatePct).totalCents)}</td>
                    <td>{v.expiresOn && st !== "approved" ? `${fmtDate(v.expiresOn, { year: true })} (${relativeDay(v.expiresOn, today).toLowerCase()})` : "—"}</td>
                    <td><Chip tone={st === "approved" ? "ok" : st.includes("expired") ? "bad" : st.includes("sent") ? "info" : undefined}>{st.replace("-", " ")}</Chip></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function AgreementsTab() {
  const { state, today } = useDemo();
  const navigate = useNavigate();
  return (
    <Panel flush sub={`${fmtMoney(state.settings.agreements.pricePerSystemCents)} per system per year · two visits · activates only after confirmed full payment`}>
      {state.agreements.length === 0 ? (
        <Empty title="No agreements yet">Start one from a customer's property.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Agreement</th>
                <th>Customer / property</th>
                <th className="r">Price / yr</th>
                <th>Term</th>
                <th>Next visit</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {state.agreements.map((a) => {
                const s = agreementSummary(state, a, today);
                const next = s.visits.map((x) => x.visit).filter((v) => v && (v.status === "scheduled" || v.status === "needs-scheduling")).sort((x, y) => (x!.start ?? "9").localeCompare(y!.start ?? "9"))[0];
                return (
                  <tr key={a.id} className="clickable" onClick={() => navigate(`/agreements/${a.id}`)}>
                    <td className="strong">{a.number}<div className="muted small">{a.systemIds.length} system{a.systemIds.length === 1 ? "" : "s"}</div></td>
                    <td>{byId(state.customers, a.customerId)?.name}<div className="muted small">{byId(state.properties, a.propertyId)?.label}</div></td>
                    <td className="r">{fmtMoney((s.term ?? s.pendingTerm)?.priceCents ?? 0)}</td>
                    <td>{s.term?.startDate ? `${fmtDate(s.term.startDate)} – ${fmtDate(s.term.endDate!, { year: true })}` : "Starts when paid"}</td>
                    <td>{next ? (next.start ? fmtDate(next.start.slice(0, 10), { year: true }) : "Needs scheduling") : "—"}</td>
                    <td><Chip tone={s.status === "active" ? "ok" : s.status === "awaiting-payment" ? "warn" : s.status === "ended" ? undefined : "brand"}>{s.statusLabel}</Chip></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function PaymentsTab() {
  const { state, now } = useDemo();
  const plan = planSync(state, now);
  const rows = [...state.payments].sort((a, b) => (b.receivedOn + b.recordedAt).localeCompare(a.receivedOn + a.recordedAt));
  return (
    <Panel flush sub="Ledger of confirmed payments. Pending or failed online checkouts never appear here.">
      {rows.length === 0 ? (
        <Empty title="No payments yet" />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Received</th>
                <th>Customer</th>
                <th>For</th>
                <th>Method</th>
                <th>Recorded by</th>
                <th className="r">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const inv = p.target.kind === "invoice" ? byId(state.invoices, p.target.invoiceId) : undefined;
                const quote = p.target.kind === "deposit" ? byId(state.quotes, p.target.quoteId) : undefined;
                return (
                  <tr key={p.id} style={p.voided ? { opacity: 0.5, textDecoration: "line-through" } : undefined}>
                    <td>{fmtDate(p.receivedOn, { year: true })}</td>
                    <td>{byId(state.customers, p.customerId)?.name}</td>
                    <td>{inv ? <Link className="link" to={`/invoices/${inv.id}`}>{inv.number}</Link> : quote ? <Link className="link" to={`/quotes/${quote.id}`}>Deposit · {quote.number}</Link> : "—"}</td>
                    <td>{PAYMENT_METHOD_LABEL[p.method]}{p.checkNumber ? ` #${p.checkNumber}` : ""}{p.reference && !p.provider ? <div className="muted small">{p.reference}</div> : null}<ProviderLine payment={p} /><SyncBadge recordKey={`payment:${p.id}`} plan={plan} compact /></td>
                    <td>{p.recordedBy === "system" ? "Provider (verified)" : byId(state.users, p.recordedBy)?.name}<div className="muted small">{fmtInstant(p.recordedAt)}</div></td>
                    <td className="r strong">{fmtMoney(p.amountCents)}{p.voided && <div className="small">Void: {p.voided.reason}</div>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
