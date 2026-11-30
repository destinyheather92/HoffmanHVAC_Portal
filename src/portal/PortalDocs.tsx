// Customer quote approval and invoice payment. No card numbers are ever collected here: with a
// Stripe key connected, the customer pays on Stripe's hosted checkout page and comes back here;
// without one, a clearly labeled stand-in checkout is shown.

import { useEffect, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { faCircleCheck, faCreditCard, faFilePdf, faLock } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { PaymentTarget } from "../domain/types";
import { fmtDate, fmtInstant } from "../domain/time";
import { fmtMoney, lineAmount } from "../domain/money";
import { describeDeposit, INVOICE_STATUS_LABEL, PAYMENT_METHOD_LABEL } from "../domain/billing";
import { downloadInvoicePdf } from "../pdf/invoicePdf";
import { PhotoThumb } from "../components/PhotoGallery";
import { usePortal } from "./PortalApp";
import { useIntegrations } from "../integrations/IntegrationsProvider";
import { api } from "../integrations/api";
import { eventFromStripeCheckout } from "../integrations/stripe";
import { Button, Callout, Chip, Empty, Field, Icon, Modal, Panel, SimTag } from "../ui/components";

export function PortalQuote() {
  const { id } = useParams();
  const { pv } = usePortal();
  const { run } = useDemo();
  const [name, setName] = useState(pv.customer.billing.contactName);
  const [pay, setPay] = useState(false);
  const returned = useStripeReturn();
  const q = pv.quotes.find((x) => x.id === id);
  if (!q) return <Empty title="Quote not found" />;
  const depositDue = q.status === "approved" ? Math.max(0, q.depositCents - q.depositPaidCents) : 0;
  return (
    <div className="stack">
      <div>
        <div className="micro">Quote {q.number}</div>
        <h1 className="page-title display">{q.title}</h1>
      </div>
      {returned}
      {q.status === "sent" && <Callout title={`Valid through ${fmtDate(q.expiresOn, { weekday: true, year: true })}`}>Issued {fmtDate(q.issuedOn, { year: true })}. Quotes are good for 30 days.</Callout>}
      {q.status === "expired" && <Callout tone="bad" title={`This quote expired on ${fmtDate(q.expiresOn, { year: true })}`}>Message us and we'll send an updated quote.</Callout>}
      {q.status === "approved" && <Callout tone="ok" title={`You approved this quote on ${fmtInstant(q.approvedAt, { year: true })}`}>Approved as “{q.approvedByName}” for {fmtMoney(q.totalCents)}.{q.revisionPending ? " We're preparing a revision; your approved version stays in effect until you approve any change." : ""}</Callout>}
      <Panel flush>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Description</th><th>Qty</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {q.lineItems.map((l) => <tr key={l.id}><td>{l.description}</td><td>{l.quantity}</td><td className="r">{fmtMoney(lineAmount(l.unitPriceCents, l.quantity))}</td></tr>)}
            </tbody>
            <tfoot>
              <tr><td colSpan={2}>Subtotal</td><td className="r">{fmtMoney(q.subtotalCents)}</td></tr>
              {q.taxCents > 0 && <tr><td colSpan={2}>Tax {q.taxRatePct}% (demo rate)</td><td className="r">{fmtMoney(q.taxCents)}</td></tr>}
              <tr><td colSpan={2}>Total</td><td className="r">{fmtMoney(q.totalCents)}</td></tr>
              {q.deposit.type !== "none" && <tr><td colSpan={2}>{describeDeposit(q.deposit)} due after approval</td><td className="r">{fmtMoney(q.depositCents)}</td></tr>}
            </tfoot>
          </table>
        </div>
        {q.notes && <div className="panel-body muted">{q.notes}</div>}
      </Panel>
      {q.status === "sent" && (
        <Panel title="Approve this quote" sub="No signature needed — tapping Approve records your approval of this exact version and price.">
          <div className="stack">
            <Field label="Your name">{(fid) => <input id={fid} className="input" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Button variant="primary" size="lg" icon={faCircleCheck} onClick={() => run(A.approveQuote, { quoteId: q.id, version: q.version, approvedByName: name }, { success: "Quote approved — thank you!", sub: q.deposit.type !== "none" ? "Next: the deposit." : undefined })}>Approve {fmtMoney(q.totalCents)}</Button>
          </div>
        </Panel>
      )}
      {depositDue > 0 && (
        <Panel title={`Deposit due: ${fmtMoney(depositDue)}`} sub="Installation starts once the deposit is confirmed. Scheduling can happen before then.">
          <div className="row wrap">
            <Button variant="primary" icon={faCreditCard} onClick={() => setPay(true)}>Pay deposit online</Button>
          </div>
          <VenmoNote reference={q.number} />
        </Panel>
      )}
      {q.status === "approved" && q.depositCents > 0 && depositDue === 0 && <Callout tone="ok" title="Deposit received">It will be credited on your final invoice.</Callout>}
      {pay && <Checkout target={{ kind: "deposit", jobId: q.jobId, quoteId: q.id }} amountCents={depositDue} label={`Deposit for quote ${q.number}`} reference={q.number} onClose={() => setPay(false)} />}
    </div>
  );
}

export function PortalInvoice() {
  const { id } = useParams();
  const { pv } = usePortal();
  const { state, today } = useDemo();
  const [pay, setPay] = useState(false);
  const returned = useStripeReturn();
  const inv = pv.invoices.find((x) => x.id === id);
  if (!inv) return <Empty title="Invoice not found" />;
  const photos = pv.photos.filter((p) => inv.photoIds.includes(p.id));
  return (
    <div className="stack">
      <div className="row-between wrap">
        <div>
          <div className="micro">{inv.kind === "agreement" ? "Maintenance agreement" : "Invoice"} {inv.number}</div>
          <h1 className="page-title display">{inv.balanceCents > 0 ? `${fmtMoney(inv.balanceCents)} due` : "Paid in full"}</h1>
          <div className="row wrap"><Chip tone={inv.status === "paid" ? "ok" : inv.status === "overdue" ? "bad" : "warn"}>{INVOICE_STATUS_LABEL[inv.status]}</Chip><span className="muted">Issued {fmtDate(inv.issuedOn, { year: true })} · due on receipt</span></div>
        </div>
        <Button icon={faFilePdf} onClick={() => downloadInvoicePdf(state, inv.id, today)}>Download PDF</Button>
      </div>
      {returned}
      <Panel flush>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Description</th><th>Qty</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {inv.lineItems.map((l) => <tr key={l.id} className={l.billable ? "" : "included"}><td>{l.description}</td><td>{l.quantity} {l.unit}</td><td className="r">{l.billable ? fmtMoney(lineAmount(l.unitPriceCents, l.quantity)) : "Included"}</td></tr>)}
            </tbody>
            <tfoot>
              <tr><td colSpan={2}>Subtotal</td><td className="r">{fmtMoney(inv.subtotalCents)}</td></tr>
              {inv.taxCents > 0 && <tr><td colSpan={2}>Tax {inv.taxRatePct}% (demo rate)</td><td className="r">{fmtMoney(inv.taxCents)}</td></tr>}
              <tr><td colSpan={2}>Total</td><td className="r">{fmtMoney(inv.totalCents)}</td></tr>
              {inv.payments.map((p) => <tr key={p.id}><td colSpan={2} className="muted">{fmtDate(p.receivedOn, { year: true })} · {p.kind === "deposit" ? "Deposit" : "Payment"} · {PAYMENT_METHOD_LABEL[p.method]}{p.checkNumber ? ` #${p.checkNumber}` : ""}</td><td className="r muted">−{fmtMoney(p.amountCents)}</td></tr>)}
              <tr><td colSpan={2}>Balance</td><td className="r">{fmtMoney(Math.max(0, inv.balanceCents))}</td></tr>
            </tfoot>
          </table>
        </div>
        {inv.note && <div className="panel-body">{inv.note}</div>}
      </Panel>
      {inv.balanceCents > 0 && (
        <Panel title="Pay">
          <div className="stack-sm">
            <div><Button variant="primary" size="lg" icon={faCreditCard} onClick={() => setPay(true)}>Pay {fmtMoney(inv.balanceCents)} online</Button></div>
            <VenmoNote reference={inv.number} />
          </div>
        </Panel>
      )}
      {photos.length > 0 && (
        <Panel title="Completion photos">
          <div className="photo-grid">{photos.map((p) => <div key={p.id} className="photo-card"><PhotoThumb photo={p} /><div className="photo-meta"><span className="photo-caption">{p.caption}</span></div></div>)}</div>
        </Panel>
      )}
      {pay && <Checkout target={{ kind: "invoice", invoiceId: inv.id }} amountCents={inv.balanceCents} label={`${inv.kind === "agreement" ? "Maintenance agreement" : "Invoice"} ${inv.number}`} reference={inv.number} onClose={() => setPay(false)} />}
    </div>
  );
}

function VenmoNote({ reference }: { reference: string }) {
  const { state } = useDemo();
  const v = state.settings.payments.venmo;
  if (!v.enabled) return null;
  return (
    <p className="small muted" style={{ marginTop: 10 }}>
      Prefer Venmo? Send to <strong>{v.handle}</strong> with “{reference}” in the note — we'll confirm it when it arrives. You can also pay by check or cash at your visit.
    </p>
  );
}

/**
 * Back from Stripe's checkout page (?stripe_session=cs_… or ?stripe_canceled=1): confirm the result
 * with Stripe through the integration server, apply it, and say what happened.
 */
function useStripeReturn() {
  const [params, setParams] = useSearchParams();
  const { getState, run } = useDemo();
  const sessionId = params.get("stripe_session");
  const canceled = params.get("stripe_canceled");
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "bad" | "info"; title: string; body?: string } | null>(null);
  useEffect(() => {
    if (!sessionId && !canceled) return;
    setParams({}, { replace: true });
    if (!sessionId) {
      setNote({ tone: "info", title: "Checkout canceled", body: "Nothing was charged. You can pay whenever you're ready." });
      return;
    }
    setNote({ tone: "info", title: "Confirming your payment with Stripe…" });
    void (async () => {
      try {
        const r = await api.stripe.getCheckout(sessionId);
        const checkout = getState().checkouts.find((c) => c.provider?.sessionId === sessionId) ?? getState().checkouts.find((c) => c.id === r.appCheckoutId);
        const event = checkout ? eventFromStripeCheckout(r, checkout.id, new Date().toISOString()) : null;
        if (event) await run(A.processPaymentEvent, { event }, { quiet: true });
        if (r.status === "paid") setNote({ tone: "ok", title: "Payment received. Thank you!", body: `Stripe confirmed ${r.methodLabel ? `your ${r.methodLabel} payment` : "your payment"}. Your balance is updated.` });
        else if (r.status === "pending") setNote({ tone: "warn", title: "Payment processing", body: "Stripe is still confirming this payment. Your balance updates as soon as it does." });
        else if (r.status === "expired") setNote({ tone: "bad", title: "That checkout expired", body: "Nothing was charged. Press Pay to start again." });
        else setNote({ tone: "info", title: "Payment not finished", body: "Nothing was charged yet. Press Pay to continue." });
      } catch {
        setNote({ tone: "warn", title: "We couldn't confirm the payment yet", body: "If you completed payment, your balance updates as soon as Stripe confirms it. There's no need to pay again." });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, canceled]);
  return note ? <Callout tone={note.tone} title={note.title}>{note.body}</Callout> : null;
}

/** Pay online: Stripe's hosted page when a Stripe key is connected, otherwise the labeled stand-in. */
function Checkout({ target, amountCents, label, reference, onClose }: { target: PaymentTarget; amountCents: number; label: string; reference: string; onClose: () => void }) {
  const { stripeMode } = useIntegrations();
  if (stripeMode === "simulated") return <SimulatedCheckout target={target} amountCents={amountCents} onClose={onClose} />;
  return <StripeCheckout target={target} amountCents={amountCents} label={label} reference={reference} live={stripeMode === "live"} onClose={onClose} />;
}

function StripeCheckout({ target, amountCents, label, reference, live, onClose }: { target: PaymentTarget; amountCents: number; label: string; reference: string; live: boolean; onClose: () => void }) {
  const { runOrThrow, state } = useDemo();
  const { pv } = usePortal();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cashApp = state.settings.payments.cashAppPay;
  const go = async () => {
    setBusy(true);
    setError(null);
    let checkoutId: string | undefined;
    try {
      const c = runOrThrow(A.startCheckout, { target, method: "card" });
      checkoutId = c.checkoutId;
      const created = await api.stripe.createCheckout({
        appCheckoutId: c.checkoutId,
        amountCents: c.amountCents,
        description: `${state.settings.business.name} · ${label}`,
        reference,
        customerEmail: pv.customer.billing.email,
        returnPath: location.pathname,
        allowCashApp: cashApp,
      });
      runOrThrow(A.attachProviderSession, { checkoutId: c.checkoutId, sessionId: created.sessionId, livemode: created.livemode });
      window.location.assign(created.url);
    } catch (e) {
      // Close the unfinished checkout so it doesn't linger as "open". Nothing was charged.
      if (checkoutId) {
        try {
          runOrThrow(A.processPaymentEvent, { event: { id: `local:${checkoutId}:not-opened`, type: "payment.failed", checkoutId, amountCents: amountCents, method: "card", occurredAt: new Date().toISOString(), failureReason: "Stripe checkout didn't open" } });
        } catch {
          /* nothing to clean up */
        }
      }
      setError(e instanceof Error ? e.message : "Couldn't open checkout.");
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Secure checkout"
      sub={live ? "Payments by Stripe" : <SimTag>Stripe test mode: no real charge</SimTag>}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={faLock} disabled={busy} onClick={go}>{busy ? "Opening Stripe…" : "Continue to secure checkout"}</Button></>}
    >
      <div className="stack">
        <div className="row-between"><span>{label}</span><strong className="num" style={{ fontSize: 22 }}>{fmtMoney(amountCents)}</strong></div>
        <p className="small">You'll pay on Stripe's secure page by card, Apple Pay or Google Pay{cashApp ? ", or Cash App Pay" : ""}, then come right back here. {state.settings.business.name} never sees your card number.</p>
        {!live && <p className="small muted">Test mode: use card 4242 4242 4242 4242, any future expiry date and any CVC.</p>}
        {error && <Callout tone="bad" title="Checkout didn't open">{error}</Callout>}
      </div>
    </Modal>
  );
}

/** Stand-in for the payment provider's hosted checkout page (no Stripe key connected). */
function SimulatedCheckout({ target, amountCents, onClose }: { target: PaymentTarget; amountCents: number; onClose: () => void }) {
  const { run, runOrThrow, state } = useDemo();
  const [method, setMethod] = useState<"card" | "cash-app-pay">("card");
  const [result, setResult] = useState<string | null>(null);
  const go = async (outcome: "success" | "pending" | "failure") => {
    try {
      const c = runOrThrow(A.startCheckout, { target, method });
      const r = await run(A.simulateCheckoutOutcome, { checkoutId: c.checkoutId, outcome });
      setResult(outcome === "success" && r?.applied ? "Payment confirmed. Your balance is updated." : outcome === "pending" ? "Payment pending. Your balance updates only when the provider confirms it." : "Payment failed. Nothing was charged and your balance is unchanged.");
    } catch (e) {
      setResult(e instanceof Error ? e.message : "Couldn't start checkout.");
    }
  };
  return (
    <Modal open onClose={onClose} title="Secure checkout" sub={<SimTag>Simulated payment provider — no real charge</SimTag>} footer={result ? <Button variant="primary" onClick={onClose}>Done</Button> : <Button onClick={onClose}>Cancel</Button>}>
      {result ? (
        <Callout tone={result.startsWith("Payment confirmed") ? "ok" : result.startsWith("Payment pending") ? "warn" : "bad"} title={result} />
      ) : (
        <div className="stack">
          <div className="row-between"><span>Paying {state.settings.business.name}</span><strong className="num" style={{ fontSize: 22 }}>{fmtMoney(amountCents)}</strong></div>
          <div className="choice-row">
            <button type="button" className="choice" aria-pressed={method === "card"} onClick={() => setMethod("card")}>Card</button>
            {state.settings.payments.cashAppPay && <button type="button" className="choice" aria-pressed={method === "cash-app-pay"} onClick={() => setMethod("cash-app-pay")}>Cash App Pay</button>}
          </div>
          <Callout title={<><Icon icon={faLock} /> In production you'd continue on the payment provider's secure page.</>}>This app never asks for or stores card numbers. For the demo, choose what the provider reports back:</Callout>
          <div className="row wrap">
            <Button variant="ok" onClick={() => go("success")}>Simulate success</Button>
            <Button onClick={() => go("pending")}>Simulate pending</Button>
            <Button variant="danger" onClick={() => go("failure")}>Simulate failure</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
