import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { faPaperPlane, faMoneyBillWave, faRepeat, faPen } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { AgreementTerm } from "../domain/types";
import { summarizeInvoice, INVOICE_STATUS_LABEL } from "../domain/billing";
import { RENEWAL_RULE_LABEL, renewalReminderDate } from "../domain/agreements";
import { fmtDate, fmtDuration } from "../domain/time";
import { fmtMoney } from "../domain/money";
import { maintenanceMinutes } from "../domain/scheduling";
import { agreementSummary } from "../data/selectors";
import { PaymentForm } from "../components/PaymentForm";
import { VisitDrawer } from "../components/VisitDrawer";
import { SimulatedMessage } from "../components/SimulatedDelivery";
import { visitSummary } from "../components/common";
import { Button, Callout, Chip, Empty, KV, Modal, PageHeader, Panel } from "../ui/components";

export default function AgreementDetail() {
  const { id } = useParams();
  const { state, today, run } = useDemo();
  const [payTerm, setPayTerm] = useState<AgreementTerm | null>(null);
  const [visitId, setVisitId] = useState<string | undefined>();
  const [sentIds, setSentIds] = useState<string[] | null>(null);
  const [sysOpen, setSysOpen] = useState(false);
  const agreement = byId(state.agreements, id);
  if (!agreement) return <Empty title="Agreement not found" action={<Button to="/billing/agreements">Agreements</Button>} />;
  const s = agreementSummary(state, agreement, today);
  const customer = byId(state.customers, agreement.customerId)!;
  const property = byId(state.properties, agreement.propertyId)!;
  const systems = state.systems.filter((x) => agreement.systemIds.includes(x.id));
  const per = (s.pendingTerm ?? s.term)?.pricePerSystemCents ?? state.settings.agreements.pricePerSystemCents;
  const latestPaid = [...s.terms].reverse().find((t) => t.status === "active");

  const send = async (t: AgreementTerm) => {
    const r = await run(A.sendInvoice, { invoiceId: t.invoiceId });
    if (r) setSentIds(r.notificationIds);
  };

  return (
    <div className="stack">
      <PageHeader
        back={{ to: `/customers/${customer.id}`, label: customer.name }}
        eyebrow={`Maintenance agreement · ${property.label}`}
        title={agreement.number}
        sub={<span className="row wrap"><Chip tone={s.status === "active" ? "ok" : s.status === "awaiting-payment" ? "warn" : s.status === "ended" ? undefined : "brand"}>{s.statusLabel}</Chip><span className="muted">{property.address.line1}, {property.address.city}</span></span>}
        actions={latestPaid && !s.pendingTerm && <Button icon={faRepeat} onClick={() => run(A.renewAgreement, { agreementId: agreement.id }, { success: "Renewal started — awaiting payment", sub: "No visits are scheduled until the renewal is paid." })}>Start renewal</Button>}
      />

      {s.pendingTerm && (
        <PendingPayment term={s.pendingTerm} onSend={() => send(s.pendingTerm!)} onRecord={() => setPayTerm(s.pendingTerm!)} />
      )}

      <div className="grid-2">
        <div className="stack">
          <Panel title="Included visits" sub="Each visit is tied to its term and visit number. Targets come from the anchor date, never from a moved visit." flush>
            {s.visits.length === 0 ? (
              <Empty title="No visits yet">They're created automatically once full payment is confirmed.</Empty>
            ) : (
              <ul className="list">
                {s.visits.map(({ job, visit, term }) => {
                  const afterAnniversary = visit?.start && term.endDate && visit.start.slice(0, 10) > term.endDate;
                  return (
                    <li key={job.id}>
                      <button type="button" className="list-item" onClick={() => visit && setVisitId(visit.id)}>
                        <div className="grow">
                          <div className="list-title">Term {term.termNumber} · visit {job.agreement!.visitNumber} of 2</div>
                          <div className="list-sub">Target {fmtDate(visit?.targetDate, { year: true, weekday: true })} · {visit ? visitSummary(visit) : "—"}</div>
                          {visit?.needsSchedulingReason && <div className="list-sub">{visit.needsSchedulingReason}</div>}
                          {afterAnniversary && <div className="list-sub">After the anniversary because of availability — kept as part of the paid term.</div>}
                        </div>
                        <Chip tone={visit?.status === "completed" ? "ok" : visit?.status === "needs-scheduling" ? "warn" : "info"}>{visit?.status === "completed" ? "Done" : visit?.status === "needs-scheduling" ? "Needs scheduling" : visit?.start && visit.targetDate && visit.start.slice(0, 10) !== visit.targetDate ? "Moved to next fit" : "Scheduled"}</Chip>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Terms" flush>
            <ul className="list">
              {s.terms.map((t) => {
                const inv = byId(state.invoices, t.invoiceId)!;
                const is = summarizeInvoice(inv, state.payments, today, state.settings.invoices.overdueAfterDays);
                return (
                  <li key={t.id} className="list-item" style={{ alignItems: "flex-start" }}>
                    <div className="grow">
                      <div className="list-title">Term {t.termNumber} · {fmtMoney(t.priceCents)} {t.renewsTermId ? "(renewal)" : ""}</div>
                      <div className="list-sub">
                        {t.status === "awaiting-payment" ? "Awaiting full payment — no visits yet" : `${fmtDate(t.startDate, { year: true })} – ${fmtDate(t.endDate, { year: true })} · paid ${fmtDate(t.paidOn, { year: true })}`}
                      </div>
                      {t.anchorRule && <div className="list-sub">Anchor {fmtDate(t.anchorDate, { year: true })}: {t.anchorRule}</div>}
                      {t.status === "active" && t.endDate && <div className="list-sub">Renewal reminder {fmtDate(renewalReminderDate(t, state.settings.agreements.renewalReminderDays), { year: true })} (30 days before expiration)</div>}
                      <Link className="link small" to={`/invoices/${inv.id}`}>{inv.number} · {INVOICE_STATUS_LABEL[is.status]}</Link>
                    </div>
                    <Chip tone={t.status === "active" ? "ok" : "warn"}>{t.status === "active" ? (t.endDate && today >= t.endDate ? "Ended" : "Paid") : "Awaiting payment"}</Chip>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>
        <div className="stack">
          <Panel title="Coverage" actions={s.terms.length === 1 && s.pendingTerm && <Button size="sm" variant="ghost" icon={faPen} onClick={() => setSysOpen(true)}>Change</Button>}>
            <div className="stack-sm">
              {systems.map((x) => (
                <div key={x.id} className="row-between small"><span><strong>{x.name}</strong> · {x.brand} {x.model}</span><span className="num">{fmtMoney(per)}</span></div>
              ))}
              <hr className="divider" />
              <KV items={[["Price", `${systems.length} × ${fmtMoney(per)} = ${fmtMoney(systems.length * per)} / year`], ["Visits", `2 per year · ${fmtDuration(maintenanceMinutes(systems.length, state.settings.schedule.minutesPerSystem))} each`], ["Billing", "Paid annually upfront. Renewal is never charged automatically."]]} />
            </div>
          </Panel>
          <Panel title="Renewal rule" sub="Not yet decided — proposed default, configurable in Settings">
            <p className="small">{RENEWAL_RULE_LABEL[state.settings.agreements.renewalAnchorRule]}.</p>
          </Panel>
        </div>
      </div>

      {payTerm && <PaymentForm open onClose={() => setPayTerm(null)} title={`Record payment · term ${payTerm.termNumber}`} target={{ kind: "invoice", invoiceId: payTerm.invoiceId }} balanceCents={summarizeInvoice(byId(state.invoices, payTerm.invoiceId)!, state.payments, today).balanceCents} />}
      <VisitDrawer visitId={visitId} onClose={() => setVisitId(undefined)} />
      <Modal open={!!sentIds} onClose={() => setSentIds(null)} title="Payment request sent" sub="What the customer received">
        <div className="stack-sm">{state.notifications.filter((n) => sentIds?.includes(n.id)).map((n) => <SimulatedMessage key={n.id} n={n} />)}</div>
      </Modal>
      {sysOpen && <SystemsModal agreementId={agreement.id} onClose={() => setSysOpen(false)} />}
    </div>
  );
}

function PendingPayment({ term, onSend, onRecord }: { term: AgreementTerm; onSend: () => void; onRecord: () => void }) {
  const { state, today } = useDemo();
  const inv = byId(state.invoices, term.invoiceId)!;
  const s = summarizeInvoice(inv, state.payments, today);
  const pendingCheckout = state.checkouts.find((c) => c.target.kind === "invoice" && c.target.invoiceId === inv.id && c.status === "pending");
  return (
    <Panel title={term.renewsTermId ? `Renewal (term ${term.termNumber}) — awaiting payment` : "Next step: payment"} sub="Only confirmed full payment activates the agreement and creates its two visits.">
      <div className="stack">
        <KV items={[["Amount", fmtMoney(s.totalCents)], ["Received", fmtMoney(s.paidCents)], ["Still owed", <strong key="o">{fmtMoney(s.balanceCents)}</strong>], ["Request", inv.status === "draft" ? "Not sent yet" : `Sent ${fmtDate(inv.issuedOn, { year: true })}`]]} />
        {s.paidCents > 0 && s.balanceCents > 0 && <Callout tone="warn" title="Partially paid">Visits are created after the remaining {fmtMoney(s.balanceCents)} is confirmed.</Callout>}
        {pendingCheckout && <Callout tone="warn" title="Online payment pending">The provider hasn't confirmed it yet, so nothing is activated. (Resolve it in Demo controls.)</Callout>}
        <div className="row wrap">
          <Button variant="primary" icon={faPaperPlane} onClick={onSend}>{inv.status === "draft" ? "Send payment request" : "Resend payment request"}</Button>
          <Button icon={faMoneyBillWave} onClick={onRecord}>Record payment</Button>
        </div>
        <p className="muted small">The customer can pay online in their portal (simulated card / Cash App Pay) or send Venmo for you to confirm.</p>
      </div>
    </Panel>
  );
}

function SystemsModal({ agreementId, onClose }: { agreementId: string; onClose: () => void }) {
  const { state, run } = useDemo();
  const a = byId(state.agreements, agreementId)!;
  const systems = state.systems.filter((s) => s.propertyId === a.propertyId && !s.retired);
  const [ids, setIds] = useState(a.systemIds);
  return (
    <Modal open onClose={onClose} title="Covered systems" sub="Can change only before the first payment." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { if (await run(A.updateAgreementSystems, { agreementId, systemIds: ids }, { success: "Coverage updated" })) onClose(); }}>Save</Button></>}>
      <div className="stack-sm">
        {systems.map((s) => (
          <label key={s.id} className="check">
            <input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds((x) => (e.target.checked ? [...x, s.id] : x.filter((i) => i !== s.id)))} />
            <div className="strong">{s.name}</div>
          </label>
        ))}
      </div>
    </Modal>
  );
}
