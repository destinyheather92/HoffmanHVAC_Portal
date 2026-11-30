import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { faPaperPlane, faFloppyDisk, faPenToSquare, faRotate, faMoneyBillWave, faArrowUpRightFromSquare, faTrash } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { DepositRule } from "../domain/types";
import { approvedVersion, computeTotals, currentVersion, depositRequired, depositPaidForJob, describeDeposit, isQuoteExpired, quoteState } from "../domain/billing";
import { addDays, fmtDate, fmtInstant, relativeDay } from "../domain/time";
import { centsToInput, fmtMoney, parseMoney } from "../domain/money";
import { LineEditor, toDraft, type DraftLine } from "../components/LineEditor";
import { PaymentForm } from "../components/PaymentForm";
import { Button, Callout, Chip, Empty, Field, KV, MoneyInput, PageHeader, Panel, Segmented } from "../ui/components";

export default function QuoteDetail() {
  const { id } = useParams();
  const { state, today, run } = useDemo();
  const navigate = useNavigate();
  const quote = byId(state.quotes, id);
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  if (!quote) return <Empty title="Quote not found" action={<Button to="/billing/quotes">Quotes</Button>} />;
  const cur = currentVersion(quote);
  const appr = approvedVersion(quote);
  const st = quoteState(quote, today);
  const shown = quote.versions.find((v) => v.version === (viewVersion ?? cur.version)) ?? cur;
  const job = byId(state.jobs, quote.jobId)!;
  const customer = byId(state.customers, quote.customerId)!;
  const apprTotal = appr ? appr.approvedTotalCents ?? computeTotals(appr.lineItems, appr.taxRatePct).totalCents : 0;
  const depReq = appr ? depositRequired(appr.deposit, apprTotal) : 0;
  const depPaid = depositPaidForJob(job.id, state.payments);
  const expired = cur.status === "sent" && isQuoteExpired(cur, today);

  const viewAsCustomer = async () => {
    await run(A.setSession, { session: { kind: "customer", customerId: customer.id } });
    navigate(`/portal/${customer.portalToken}/quotes/${quote.id}`);
  };

  return (
    <div className="stack">
      <PageHeader
        back={{ to: `/jobs/${job.id}`, label: `Job #${job.number}` }}
        eyebrow={`Quote · ${customer.name}`}
        title={`${quote.number} · ${quote.title}`}
        sub={<span className="row wrap"><Chip tone={st === "approved" ? "ok" : st.includes("expired") ? "bad" : st.includes("sent") ? "info" : undefined}>{st.replace("-", " ")}</Chip><span className="muted">Version {cur.version}</span></span>}
        actions={
          <>
            <Button variant="ghost" icon={faArrowUpRightFromSquare} onClick={viewAsCustomer}>View as customer</Button>
            {cur.status !== "draft" && <Button icon={faPenToSquare} onClick={() => run(A.reviseQuote, { quoteId: quote.id }, { success: "Revision started", sub: "The version the customer saw stays unchanged." })}>Revise</Button>}
            {cur.status === "sent" && <Button variant={expired ? "primary" : "default"} icon={faRotate} onClick={() => run(A.reissueQuote, { quoteId: quote.id }, { success: "Quote reissued", sub: `New 30-day expiration: ${fmtDate(addDays(today, state.settings.quotes.validDays), { year: true })}` })}>Reissue</Button>}
          </>
        }
      />

      {expired && <Callout tone="bad" title={`Expired on ${fmtDate(cur.expiresOn, { year: true, weekday: true })}`}>The customer can't approve an expired quote. Reissue it to send the same quote with a fresh 30-day expiration — validity is never extended silently.</Callout>}
      {cur.status === "sent" && !expired && (
        <Callout title={`Valid through ${fmtDate(cur.expiresOn, { year: true, weekday: true })} (${relativeDay(cur.expiresOn!, today).toLowerCase()})`}>Issued {fmtDate(cur.issuedOn, { year: true })}; quotes are valid 30 days from issue. A reminder goes to the customer and Jacob 3 days before it expires.</Callout>
      )}
      {appr && (
        <Callout tone="ok" title={`Customer approved v${appr.version} · ${fmtMoney(apprTotal)}`}>
          Tapped Approve in the portal as “{appr.approvedByName}” on {fmtInstant(appr.approvedAt, { weekday: true, year: true })}. {cur.version !== appr.version ? `Revision v${cur.version} is ${cur.status === "draft" ? "a draft" : "awaiting approval"}; the approved version stays in effect until the customer approves the change.` : ""}
        </Callout>
      )}

      {quote.versions.length > 1 && (
        <Segmented
          label="Versions"
          value={String(shown.version)}
          onChange={(v) => setViewVersion(Number(v))}
          options={quote.versions.map((v) => ({ value: String(v.version), label: `v${v.version} · ${v.status}` }))}
        />
      )}

      <div className="grid-2">
        <div className="stack">{shown.version === cur.version && cur.status === "draft" ? <DraftEditor quoteId={quote.id} /> : <VersionView quoteId={quote.id} version={shown.version} />}</div>
        <div className="stack">
          <Panel title="Deposit">
            {appr ? (
              <div className="stack-sm">
                <KV items={[["Rule", describeDeposit(appr.deposit)], ["Required", fmtMoney(depReq)], ["Received", fmtMoney(depPaid)]]} />
                {depReq > depPaid ? (
                  <>
                    <Chip tone="warn">Deposit pending — installation can't start</Chip>
                    <Button icon={faMoneyBillWave} onClick={() => setDepositOpen(true)}>Record deposit payment</Button>
                    <p className="muted small">The customer can also pay it online from their portal (simulated checkout).</p>
                  </>
                ) : depReq > 0 ? (
                  <Chip tone="ok">Deposit paid — it will be credited on the final invoice</Chip>
                ) : (
                  <p className="muted small">No deposit required.</p>
                )}
              </div>
            ) : (
              <p className="muted small">After approval, the customer pays the deposit ({describeDeposit(cur.deposit).toLowerCase()}{cur.deposit.type !== "none" ? `: ${fmtMoney(depositRequired(cur.deposit, computeTotals(cur.lineItems, cur.taxRatePct).totalCents))}` : ""}).</p>
            )}
          </Panel>
          <Panel title="Job">
            <KV items={[["Job", <Link key="j" className="link" to={`/jobs/${job.id}`}>#{job.number} {job.title}</Link>], ["Customer", <Link key="c" className="link" to={`/customers/${customer.id}`}>{customer.name}</Link>], ["Property", byId(state.properties, quote.propertyId)?.label ?? ""]]} />
          </Panel>
        </div>
      </div>
      {appr && <PaymentForm open={depositOpen} onClose={() => setDepositOpen(false)} title="Record deposit payment" target={{ kind: "deposit", jobId: job.id, quoteId: quote.id }} balanceCents={Math.max(0, depReq - depPaid)} />}
    </div>
  );
}

function VersionView({ quoteId, version }: { quoteId: string; version: number }) {
  const { state } = useDemo();
  const q = byId(state.quotes, quoteId)!;
  const v = q.versions.find((x) => x.version === version)!;
  const t = computeTotals(v.lineItems, v.taxRatePct);
  return (
    <Panel title={`Version ${v.version}`} sub={`${v.status}${v.issuedOn ? ` · issued ${fmtDate(v.issuedOn, { year: true })}` : ""}${v.expiresOn ? ` · expires ${fmtDate(v.expiresOn, { year: true })}` : ""}${v.supersededReason ? ` · ${v.supersededReason}` : ""}`} flush>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Description</th><th>Qty</th><th className="r">Price</th><th className="r">Amount</th></tr>
          </thead>
          <tbody>
            {v.lineItems.map((l) => (
              <tr key={l.id}><td>{l.description}{l.taxable && <span className="muted small"> · taxable</span>}</td><td>{l.quantity}</td><td className="r">{fmtMoney(l.unitPriceCents)}</td><td className="r">{fmtMoney(Math.round(l.unitPriceCents * l.quantity))}</td></tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={3}>Subtotal</td><td className="r">{fmtMoney(t.subtotalCents)}</td></tr>
            {t.taxCents > 0 && <tr><td colSpan={3}>Tax {v.taxRatePct}% (demo rate)</td><td className="r">{fmtMoney(t.taxCents)}</td></tr>}
            <tr><td colSpan={3}>Total</td><td className="r">{fmtMoney(t.totalCents)}</td></tr>
            <tr><td colSpan={3}>{describeDeposit(v.deposit)}</td><td className="r">{fmtMoney(depositRequired(v.deposit, t.totalCents))}</td></tr>
          </tfoot>
        </table>
      </div>
      {v.notes && <div className="panel-body muted">{v.notes}</div>}
    </Panel>
  );
}

function DraftEditor({ quoteId }: { quoteId: string }) {
  const { state, run, runOrThrow } = useDemo();
  const q = byId(state.quotes, quoteId)!;
  const cur = currentVersion(q);
  const [title, setTitle] = useState(q.title);
  const [lines, setLines] = useState<DraftLine[]>(() => cur.lineItems.map(toDraft));
  const [dep, setDep] = useState<DepositRule["type"]>(cur.deposit.type);
  const [pct, setPct] = useState(cur.deposit.type === "percent" ? String(cur.deposit.percent) : "30");
  const [amt, setAmt] = useState(cur.deposit.type === "amount" ? centsToInput(cur.deposit.amountCents) : "");
  const [notes, setNotes] = useState(cur.notes);
  useEffect(() => {
    setLines(cur.lineItems.map(toDraft));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur.version]);
  const deposit: DepositRule = dep === "percent" ? { type: "percent", percent: Number(pct) } : dep === "amount" ? { type: "amount", amountCents: parseMoney(amt) ?? 0 } : { type: "none" };
  const tax = state.settings.tax.enabled ? state.settings.tax.ratePct : 0;
  const totals = computeTotals(lines.map((l) => ({ ...l, id: l.key, billable: true, source: "quote" as const })), tax);
  const payload = { quoteId, title, deposit, notes, lineItems: lines.map(({ key: _k, ...l }) => l) };
  const save = () => run(A.updateQuoteDraft, payload, { success: "Draft saved" });
  const send = async () => {
    try {
      runOrThrow(A.updateQuoteDraft, payload);
    } catch {
      return save();
    }
    await run(A.sendQuote, { quoteId }, { success: "Quote sent (simulated)", sub: "The customer can approve it in their portal for 30 days." });
  };
  return (
    <Panel title={`Draft · version ${cur.version}`} sub="Job-specific quote. Valid 30 days from the day it's sent." footer={<div className="row wrap"><Button icon={faFloppyDisk} onClick={save}>Save draft</Button><Button variant="primary" icon={faPaperPlane} disabled={lines.length === 0} onClick={send}>Send to customer</Button>{q.versions.length > 1 && <Button variant="ghost" icon={faTrash} onClick={() => run(A.discardQuoteDraft, { quoteId }, { success: "Revision discarded" })}>Discard revision</Button>}</div>}>
      <div className="stack">
        <Field label="Title">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <LineEditor lines={lines} onChange={setLines} />
        <div className="row-between strong"><span>Total {tax > 0 ? `(incl. ${tax}% demo tax on taxable lines)` : ""}</span><span className="num">{fmtMoney(totals.totalCents)}</span></div>
        <Field label="Required deposit">
          <div className="row wrap">
            <Segmented label="Deposit type" value={dep} onChange={setDep} options={[{ value: "none", label: "None" }, { value: "percent", label: "Percent" }, { value: "amount", label: "Dollar amount" }]} />
            {dep === "percent" && <><input className="input" style={{ width: 90 }} type="number" min={1} max={100} value={pct} onChange={(e) => setPct(e.target.value)} aria-label="Deposit percent" /> <span>% = {fmtMoney(depositRequired(deposit, totals.totalCents))}</span></>}
            {dep === "amount" && <div style={{ width: 160 }}><MoneyInput value={amt} onChange={setAmt} /></div>}
          </div>
        </Field>
        <Field label="Notes for the customer">{(id) => <textarea id={id} className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </div>
    </Panel>
  );
}
