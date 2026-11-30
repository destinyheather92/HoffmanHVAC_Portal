import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { faPlay, faCircleCheck, faHandshakeSimple, faFileSignature, faFileInvoiceDollar, faMoneyBillWave, faComments, faPen, faLock, faBan } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import { can, fieldJobView } from "../domain/permissions";
import { fmtDate, fmtDuration, fmtInstant, fmtHours } from "../domain/time";
import { centsToInput, fmtMoney, parseMoney } from "../domain/money";
import { summarizeInvoice, INVOICE_STATUS_LABEL, quoteState } from "../domain/billing";
import { depositInfo, jobVisits, quoteFor } from "../data/selectors";
import { AddressBlock, JobStatusChip, KindChip, PhoneLink, TeamNotes, visitSummary } from "../components/common";
import { MaterialsPanel } from "../components/MaterialsPanel";
import { PhotoGallery } from "../components/PhotoGallery";
import { PaymentForm } from "../components/PaymentForm";
import { VisitDrawer } from "../components/VisitDrawer";
import { Button, Callout, Chip, Empty, Field, Icon, KV, Modal, MoneyInput, PageHeader, Panel, PrivateTag } from "../ui/components";
import { useToast } from "../ui/Toast";

export default function JobDetail() {
  const { id } = useParams();
  const { state, today, me, run, now } = useDemo();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [visitId, setVisitId] = useState<string | undefined>();
  const [noteOpen, setNoteOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeReason, setCloseReason] = useState("");

  useEffect(() => {
    const t = (location.state as { toast?: string } | null)?.toast;
    if (t) toast(t);
    if (location.hash) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    if (location.hash === "#complete") setCompleteOpen(true);
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const job = byId(state.jobs, id);
  const owner = can(me, "view-prices");
  const fv = job && !owner ? fieldJobView(state, job.id) : undefined;
  if (!job || (!owner && !fv)) return <Empty title="Job not available" action={<Button to="/">Back to Today</Button>}>{!owner ? "Only jobs on the crew schedule are visible in field view." : null}</Empty>;
  const customer = byId(state.customers, job.customerId)!;
  const property = byId(state.properties, job.propertyId)!;
  const systems = state.systems.filter((s) => job.systemIds.includes(s.id));
  const visits = jobVisits(state, job.id).filter((v) => v.status !== "canceled" || owner);
  const photos = state.photos.filter((p) => p.jobId === job.id);
  const deposit = depositInfo(state, job);
  const q = quoteFor(state, job);
  const inv = job.invoiceId ? byId(state.invoices, job.invoiceId) : undefined;
  const invSummary = inv && summarizeInvoice(inv, state.payments, today, state.settings.invoices.overdueAfterDays);
  const entries = state.jobTime.filter((e) => e.jobId === job.id && (owner || e.userId === me?.id));
  const timeTotal = entries.reduce((a, e) => a + (Date.parse(e.endAt ?? now) - Date.parse(e.startAt)), 0);
  const convos = state.conversations.filter((c) => c.jobId === job.id);
  const depositBlocked = owner ? job.kind === "installation" && (!deposit || deposit.pending) : !!fv?.depositBlocked;
  const agreement = job.agreement ? byId(state.agreements, job.agreement.agreementId) : undefined;

  return (
    <div className="stack">
      <PageHeader
        back={owner ? { to: `/customers/${customer.id}`, label: customer.name } : { to: "/", label: "Today" }}
        eyebrow={`Job #${job.number} · ${customer.name} · ${property.address.line1}`}
        title={job.title}
        sub={<span className="row wrap"><KindChip kind={job.kind} /><JobStatusChip state={state} job={job} today={today} />{agreement && <Chip tone="ok">Agreement {agreement.number} · visit {job.agreement!.visitNumber} of 2</Chip>}</span>}
        actions={
          <>
            {job.status === "open" && can(me, "work-jobs") && <Button variant="dark" icon={faPlay} disabled={depositBlocked} title={depositBlocked ? "Deposit pending" : undefined} onClick={() => run(A.startJob, { jobId: job.id }, { success: "Job started" })}>Start job</Button>}
            {(job.status === "in-progress" || (job.status === "open" && job.kind !== "installation")) && can(me, "work-jobs") && <Button variant="ok" icon={faCircleCheck} onClick={() => setCompleteOpen(true)}>Complete job</Button>}
            {owner && job.billing === "ready" && inv && <Button variant="primary" icon={faFileInvoiceDollar} to={`/invoices/${inv.id}`}>Review invoice</Button>}
          </>
        }
      />
      {depositBlocked && job.status === "open" && (
        <Callout tone="warn" title="Deposit pending — installation can't start yet">
          {owner && deposit ? `${fmtMoney(deposit.paid)} of ${fmtMoney(deposit.required)} received. Scheduling is separate: the visit can stay on the calendar.` : owner ? "The customer hasn't approved the quote yet." : "The required deposit hasn't been confirmed yet. Jacob or Destiny will let you know."}
        </Callout>
      )}
      {job.billing === "ready" && (
        <Callout tone="info" title="Completed — Ready to invoice">{owner ? "Review prices, materials and photos, then send. Nothing was emailed automatically." : "Destiny or Jacob will review and send the invoice."}</Callout>
      )}

      <div className="grid-2">
        <div className="stack">
          <Panel title="Work">
            <div className="stack-sm">
              <p>{job.description}</p>
              {systems.length > 0 && (
                <div>
                  <div className="micro">Equipment</div>
                  {systems.map((s) => (
                    <div key={s.id} className="small">
                      <strong>{s.name}</strong> — {s.brand} {s.model} · S/N {s.serial}
                    </div>
                  ))}
                </div>
              )}
              {job.teamNote && <p className="small"><PrivateTag /> {job.teamNote}</p>}
              {owner && <div><Button size="sm" variant="ghost" icon={faPen} onClick={() => setNoteOpen(true)}>Edit job note</Button></div>}
              {job.completionNote && <p className="small"><span className="micro">Completion note (internal)</span><br />{job.completionNote}</p>}
            </div>
          </Panel>

          {job.kind === "repair" && (
            <Panel title="Customer approval" sub="Jacob sets the price; customer approves onsite — no signature">
              {job.approval ? (
                <Callout tone="ok" title={`Customer approved onsite${owner ? ` · ${fmtMoney(job.approval.amountCents)}` : ""}`}>
                  {job.approval.workDescription}. Approved by {job.approval.approvedByName}; recorded by {byId(state.users, job.approval.recordedBy)?.name} on {fmtInstant(job.approval.recordedAt, { weekday: true })}.
                </Callout>
              ) : (
                <p className="muted">No approval recorded yet.</p>
              )}
              {can(me, "record-approval") && job.billing !== "invoiced" && (
                <div style={{ marginTop: 10 }}>
                  <Button icon={faHandshakeSimple} variant={job.approval ? "default" : "primary"} onClick={() => setApprovalOpen(true)}>{job.approval ? "Change approved price" : "Record “Customer approved onsite”"}</Button>
                </div>
              )}
            </Panel>
          )}

          {job.kind === "installation" && owner && (
            <Panel title="Quote & deposit" actions={q ? <Button size="sm" to={`/quotes/${q.quote.id}`} icon={faFileSignature}>Open quote</Button> : <Button size="sm" variant="primary" icon={faFileSignature} onClick={async () => { const r = await run(A.createQuote, { jobId: job.id, lineItems: [], deposit: { type: "percent", percent: 30 } }); if (r) navigate(`/quotes/${r.quoteId}`); }}>Create quote</Button>}>
              {q ? (
                <div className="stack-sm">
                  <KV
                    items={[
                      ["Quote", `${q.quote.number} · v${q.current.version} · ${quoteState(q.quote, today).replace("-", " ")}`],
                      ["Approved", q.approved ? `v${q.approved.version} · ${fmtMoney(q.approved.approvedTotalCents ?? 0)} by ${q.approved.approvedByName} on ${fmtInstant(q.approved.approvedAt)}` : "Not yet"],
                      ...(deposit ? ([["Deposit", `${fmtMoney(deposit.paid)} of ${fmtMoney(deposit.required)} received`]] as [string, string][]) : []),
                    ]}
                  />
                  {deposit?.pending && can(me, "record-payments") && <div><Button icon={faMoneyBillWave} onClick={() => setDepositOpen(true)}>Record deposit payment</Button></div>}
                  {q.current.status === "draft" && q.approved && <Callout tone="warn" title="Revision in progress">The customer's approved version stays in effect until they approve the revision.</Callout>}
                </div>
              ) : (
                <p className="muted">Create a job-specific quote. Valid 30 days from issue.</p>
              )}
            </Panel>
          )}
          {job.kind === "installation" && !owner && fv?.depositBlocked === false && <Callout tone="ok" title="Quote approved and deposit received" />}

          <Panel title="Materials" id="materials" sub={owner ? undefined : "Pick items and quantities — prices are handled in the office."}>
            <MaterialsPanel job={job} />
          </Panel>

          <Panel title="Photos" id="photos" sub="Internal unless an owner shares them or adds them to the invoice">
            <PhotoGallery photos={photos} propertyId={property.id} jobId={job.id} defaultStage={job.status === "open" ? "before" : job.status === "completed" ? "after" : "during"} />
          </Panel>
        </div>

        <div className="stack">
          <Panel title={customer.name} sub={property.label}>
            <div className="stack-sm">
              <AddressBlock address={property.address} />
              <KV
                items={[
                  ["Site contact", <span key="s">{property.siteContact.name} · <PhoneLink phone={property.siteContact.phone} /></span>],
                  ["Customer", <PhoneLink key="c" phone={customer.billing.phone} label={`${customer.billing.contactName} · ${customer.billing.phone}`} />],
                ]}
              />
              <TeamNotes property={property} />
              {owner && <Link className="link small" to={`/customers/${customer.id}`}>Customer record, other properties & history →</Link>}
            </div>
          </Panel>

          <Panel title="Appointment" flush>
            {visits.length === 0 ? (
              <Empty title="No visit" />
            ) : (
              <ul className="list">
                {visits.map((v) => (
                  <li key={v.id}>
                    <button type="button" className="list-item" onClick={() => owner && setVisitId(v.id)} style={{ cursor: owner ? "pointer" : "default" }}>
                      <div className="grow">
                        <div className="list-title">{visitSummary(v)}</div>
                        <div className="list-sub">
                          {v.status === "canceled" ? `Canceled: ${v.cancelReason}` : v.status === "completed" ? "Completed" : v.needsSchedulingReason ?? (v.targetDate ? `Due ${fmtDate(v.targetDate, { year: true })} (agreement target)` : "Scheduled")}
                        </div>
                        {owner && v.conflictNote && <div className="list-sub">Note: {v.conflictNote}</div>}
                      </div>
                      {owner && v.status !== "completed" && v.status !== "canceled" && <Chip tone="info">{v.status === "scheduled" ? "Reschedule" : "Schedule"}</Chip>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Time on this job" sub={owner ? "Jacob and Jordan's job time" : "Your time on this job"}>
            {entries.length === 0 ? (
              <p className="muted small">No job time yet. It's linked automatically when someone clocked in arrives at this address.</p>
            ) : (
              <div className="stack-sm">
                {entries.map((e) => (
                  <div key={e.id} className="row-between small">
                    <span>{byId(state.users, e.userId)?.name} · {fmtInstant(e.startAt)}–{e.endAt ? fmtInstant(e.endAt).split(", ")[1] : "now"}</span>
                    <span className="num">{fmtDuration((Date.parse(e.endAt ?? now) - Date.parse(e.startAt)) / 60000)} · {e.source === "location" ? "location" : "manual"}</span>
                  </div>
                ))}
                <div className="strong">Total {fmtHours(timeTotal)}</div>
              </div>
            )}
          </Panel>

          {owner && (
            <Panel title="Invoice" actions={inv ? <Button size="sm" to={`/invoices/${inv.id}`}>Open</Button> : job.status !== "canceled" && job.billing !== "covered" ? <Button size="sm" onClick={async () => { const r = await run(A.createDraftForJob, { jobId: job.id }); if (r) navigate(`/invoices/${r.invoiceId}`); }}>Create draft</Button> : undefined}>
              {inv && invSummary ? (
                <KV items={[["Number", inv.number], ["Status", INVOICE_STATUS_LABEL[invSummary.status]], ["Total", fmtMoney(invSummary.totalCents)], ["Paid", fmtMoney(invSummary.paidCents)], ["Balance", <strong key="b">{fmtMoney(invSummary.balanceCents)}</strong>]]} />
              ) : job.billing === "covered" ? (
                <p className="muted small">Covered by the maintenance agreement — nothing to bill.</p>
              ) : (
                <p className="muted small">The draft invoice is created from this job when it's approved or completed.</p>
              )}
              {job.billing === "ready" && (
                <div className="row wrap" style={{ marginTop: 10 }}>
                  <Button size="sm" variant="ghost" icon={faBan} onClick={() => setCloseOpen(true)}>Close without invoice</Button>
                </div>
              )}
            </Panel>
          )}

          {owner && (
            <Panel title="Messages about this job" flush actions={<Button size="sm" icon={faComments} to={convos[0] ? `/messages/${convos[0].id}` : `/messages?new=${customer.id}&job=${job.id}`}>{convos[0] ? "Open" : "Message"}</Button>}>
              {convos.length === 0 ? <Empty title="No messages" /> : convos.map((c) => <Link key={c.id} to={`/messages/${c.id}`} className="queue-item">{c.subject}</Link>)}
            </Panel>
          )}
          {!owner && (
            <p className="muted small"><Icon icon={faLock} /> Field view: prices, invoices and other people's time are hidden.</p>
          )}
        </div>
      </div>

      {approvalOpen && <ApprovalModal jobId={job.id} onClose={() => setApprovalOpen(false)} />}
      <CompleteModal open={completeOpen} onClose={() => setCompleteOpen(false)} jobId={job.id} />
      {deposit && q && <PaymentForm open={depositOpen} onClose={() => setDepositOpen(false)} title="Record deposit payment" target={{ kind: "deposit", jobId: job.id, quoteId: q.quote.id }} balanceCents={deposit.required - deposit.paid} />}
      <VisitDrawer visitId={visitId} onClose={() => setVisitId(undefined)} />
      <NoteModal open={noteOpen} onClose={() => setNoteOpen(false)} jobId={job.id} initial={job.teamNote ?? ""} />
      <Modal open={closeOpen} onClose={() => setCloseOpen(false)} title="Close without an invoice?" footer={<><Button onClick={() => setCloseOpen(false)}>Cancel</Button><Button variant="primary" disabled={!closeReason.trim()} onClick={async () => { if (await run(A.closeWithoutInvoice, { jobId: job.id, reason: closeReason }, { success: "Closed without invoice" })) setCloseOpen(false); }}>Close job</Button></>}>
        <Field label="Reason">{(fid) => <input id={fid} className="input" value={closeReason} onChange={(e) => setCloseReason(e.target.value)} placeholder="e.g. Warranty callback, no charge" />}</Field>
      </Modal>
    </div>
  );
}

function ApprovalModal({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const { state, run } = useDemo();
  const job = byId(state.jobs, jobId)!;
  const customer = byId(state.customers, job.customerId)!;
  const [who, setWho] = useState(job.approval?.approvedByName ?? customer.billing.contactName);
  const [amount, setAmount] = useState(job.approval ? centsToInput(job.approval.amountCents) : "");
  const [work, setWork] = useState(job.approval?.workDescription ?? job.description.replace(/\.$/, ""));
  const cents = parseMoney(amount);
  return (
    <Modal
      open
      onClose={onClose}
      title="Customer approved onsite"
      sub="Records who approved, the price and when. No signature needed. The draft invoice is created from this."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!cents || !who.trim() || !work.trim()} onClick={async () => { if (await run(A.recordOnsiteApproval, { jobId, approvedByName: who, amountCents: cents!, workDescription: work }, { success: "Approval recorded", sub: "Draft invoice ready — nothing was sent." })) onClose(); }}>Record approval</Button></>}
    >
      <div className="stack">
        <Field label="Approved work">{(id) => <textarea id={id} className="textarea" value={work} onChange={(e) => setWork(e.target.value)} />}</Field>
        <div className="form-grid">
          <Field label="Price (set by Jacob)">{(id) => <MoneyInput id={id} value={amount} onChange={setAmount} autoFocus />}</Field>
          <Field label="Approved by">{(id) => <input id={id} className="input" value={who} onChange={(e) => setWho(e.target.value)} />}</Field>
        </div>
        <p className="muted small">Repair invoices are due on completion. Materials you add are marked “included” by default; you can make any billable when reviewing.</p>
      </div>
    </Modal>
  );
}

function CompleteModal({ open, onClose, jobId }: { open: boolean; onClose: () => void; jobId: string }) {
  const { state, run, me } = useDemo();
  const [note, setNote] = useState("");
  const job = byId(state.jobs, jobId)!;
  const photos = state.photos.filter((p) => p.jobId === jobId).length;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Complete this job?"
      footer={<><Button onClick={onClose}>Not yet</Button><Button variant="ok" icon={faCircleCheck} onClick={async () => { if (await run(A.completeJob, { jobId, note }, { success: "Job completed", sub: can(me, "view-prices") ? "It's in Ready to invoice for review." : "Sent to Destiny/Jacob to invoice." })) onClose(); }}>Mark complete</Button></>}
    >
      <div className="stack">
        <KV items={[["Materials", `${job.materials.length} item${job.materials.length === 1 ? "" : "s"} recorded`], ["Photos", `${photos} uploaded`], ["Next", job.agreement && job.materials.length === 0 ? "Covered by agreement — no invoice needed" : "Goes to Ready to invoice. No invoice is emailed until an owner reviews and sends it."]]} />
        <Field label="Completion note (internal, optional)">{(id) => <textarea id={id} className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Unit running, 20° split" />}</Field>
        <p className="muted small">Completing a job stops job timers on it. Nobody is clocked out.</p>
      </div>
    </Modal>
  );
}

function NoteModal({ open, onClose, jobId, initial }: { open: boolean; onClose: () => void; jobId: string; initial: string }) {
  const { run } = useDemo();
  const [v, setV] = useState(initial);
  useEffect(() => setV(initial), [initial, open]);
  return (
    <Modal open={open} onClose={onClose} title="Job note" sub={<PrivateTag>Team only — never shown to the customer</PrivateTag>} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { if (await run(A.setJobTeamNote, { jobId, teamNote: v }, { success: "Note saved" })) onClose(); }}>Save</Button></>}>
      <textarea className="textarea" value={v} onChange={(e) => setV(e.target.value)} aria-label="Job note" />
    </Modal>
  );
}

