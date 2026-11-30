import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { faFilePdf, faPaperPlane, faMoneyBillWave, faPlus, faTrash, faBoxOpen, faBan } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { Invoice, LineItem } from "../domain/types";
import { approvedVersion, INVOICE_STATUS_LABEL, PAYMENT_METHOD_LABEL, summarizeInvoice } from "../domain/billing";
import { centsToInput, fmtMoney, lineAmount, parseMoney } from "../domain/money";
import { fmtDate, fmtInstant } from "../domain/time";
import { downloadInvoicePdf } from "../pdf/invoicePdf";
import { CatalogPicker } from "../components/MaterialsPanel";
import { PaymentForm } from "../components/PaymentForm";
import { PhotoThumb, STAGE_LABEL } from "../components/PhotoGallery";
import { SimulatedMessage } from "../components/SimulatedDelivery";
import { AddressBlock } from "../components/common";
import { ProviderLine, SyncBadge } from "../components/AccountingBadges";
import { planSync } from "../domain/accounting";
import { Button, Callout, Chip, Empty, Field, KV, Modal, MoneyInput, PageHeader, Panel, SimTag } from "../ui/components";

export default function InvoiceDetail() {
  const { id } = useParams();
  const { state, today, now, run } = useDemo();
  const [payOpen, setPayOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sentIds, setSentIds] = useState<string[] | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [voidId, setVoidId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const inv = byId(state.invoices, id);
  if (!inv) return <Empty title="Invoice not found" action={<Button to="/billing">Billing</Button>} />;
  const customer = byId(state.customers, inv.customerId)!;
  const property = byId(state.properties, inv.propertyId)!;
  const job = inv.jobId ? byId(state.jobs, inv.jobId) : undefined;
  const term = inv.agreementTermId ? byId(state.terms, inv.agreementTermId) : undefined;
  const agreement = term ? byId(state.agreements, term.agreementId) : undefined;
  const s = summarizeInvoice(inv, state.payments, today, state.settings.invoices.overdueAfterDays);
  const draft = inv.status === "draft";
  const editable = draft && inv.kind !== "agreement";
  const photos = job ? state.photos.filter((p) => p.jobId === job.id) : [];
  const approvedCents = job?.approval?.amountCents ?? (job?.quoteId ? approvedVersion(byId(state.quotes, job.quoteId)!)?.approvedTotalCents : undefined);
  const plan = planSync(state, now);
  const sentNotes = state.notifications.filter((n) => n.attachment?.invoiceId === inv.id || (n.link?.endsWith(`/invoices/${inv.id}`) && n.kind !== "portal-message"));

  const pdf = async () => {
    setPdfBusy(true);
    try {
      await downloadInvoicePdf(state, inv.id, today);
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="stack">
      <PageHeader
        back={job ? { to: `/jobs/${job.id}`, label: `Job #${job.number}` } : agreement ? { to: `/agreements/${agreement.id}`, label: `Agreement ${agreement.number}` } : { to: "/billing/invoices", label: "Invoices" }}
        eyebrow={`${inv.kind === "agreement" ? "Agreement payment request" : "Invoice"} · ${customer.name}`}
        title={inv.number}
        sub={<span className="row wrap"><Chip tone={s.status === "paid" ? "ok" : s.status === "overdue" ? "bad" : s.status === "draft" ? undefined : "warn"}>{INVOICE_STATUS_LABEL[s.status]}</Chip>{inv.issuedOn && <span className="muted">Issued {fmtDate(inv.issuedOn, { year: true })} · due on receipt</span>}{inv.status === "sent" && !inv.sentAt && <span className="muted">(issued when payment was recorded — not emailed)</span>}<SyncBadge recordKey={`invoice:${inv.id}`} plan={plan} /></span>}
        actions={
          <>
            <Button icon={faFilePdf} onClick={pdf} disabled={pdfBusy}>{pdfBusy ? "Building PDF…" : "Download PDF"}</Button>
            {s.balanceCents > 0 && <Button icon={faMoneyBillWave} onClick={() => setPayOpen(true)}>Record payment</Button>}
            {inv.status !== "void" && s.balanceCents > 0 && <Button variant="primary" icon={faPaperPlane} onClick={() => setSendOpen(true)}>{draft ? "Review & send" : "Resend"}</Button>}
          </>
        }
      />

      {draft && <Callout tone="info" title="Draft — not sent">Nothing goes to the customer until you press Send. Review prices, materials and photos first.</Callout>}
      {inv.staleMaterials && <Callout tone="warn" title="Job materials changed after this invoice was sent">The sent invoice wasn't changed. Review the job's materials and contact the customer if needed.</Callout>}
      {approvedCents !== undefined && s.totalCents > approvedCents && (
        <Callout tone="warn" title={`Total is ${fmtMoney(s.totalCents - approvedCents)} more than the customer approved (${fmtMoney(approvedCents)})`}>
          {job?.approval ? "Billable materials were added on top of the onsite price." : "Lines differ from the approved quote."} Mark them Included, or confirm the change with the customer first.
        </Callout>
      )}

      <div className="grid-2">
        <div className="stack">
          <Panel title="Line items" sub={editable ? "Choose what's billable vs included. Historical lines keep their own description and price." : undefined} flush footer={editable ? <div className="row wrap"><Button size="sm" icon={faBoxOpen} onClick={() => setCatalogOpen(true)}>Add from catalog</Button><Button size="sm" icon={faPlus} onClick={() => setCustomOpen(true)}>Custom line</Button></div> : undefined}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th style={{ width: 90 }}>Qty</th>
                    <th className="r" style={{ width: 120 }}>Price</th>
                    <th style={{ width: 120 }}>Billing</th>
                    <th className="r" style={{ width: 110 }}>Amount</th>
                    {editable && <th style={{ width: 40 }} />}
                  </tr>
                </thead>
                <tbody>
                  {inv.lineItems.map((l) => (
                    <LineRow key={l.id} inv={inv} line={l} editable={editable} />
                  ))}
                  {inv.lineItems.length === 0 && (
                    <tr><td colSpan={6} className="muted">No lines yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>

          {job && (
            <Panel title="Photos for the customer" sub="Checked photos go in the PDF's completion-photo appendix and the customer's invoice page. Others stay internal.">
              {photos.length === 0 ? (
                <p className="muted small">No photos on this job.</p>
              ) : (
                <div className="photo-grid">
                  {photos.map((p) => (
                    <div key={p.id} className="photo-card">
                      <PhotoThumb photo={p} />
                      <div className="photo-meta">
                        <span className="photo-caption">{p.caption || "Untitled"}</span>
                        <span className="muted small">{STAGE_LABEL[p.stage]}</span>
                        <label className="check-inline small">
                          <input type="checkbox" checked={p.onInvoice} onChange={(e) => run(A.setPhotoVisibility, { photoId: p.id, onInvoice: e.target.checked })} /> On invoice
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {editable && (
            <Panel title="Note to customer" sub="Printed on the invoice">
              <textarea className="textarea" defaultValue={inv.note} onBlur={(e) => e.target.value !== inv.note && run(A.setInvoiceNote, { invoiceId: inv.id, note: e.target.value })} placeholder="e.g. Thank you! We recommend a coil cleaning in spring." aria-label="Note to customer" />
            </Panel>
          )}

          {sentNotes.length > 0 && (
            <Panel title="Delivered" sub={<SimTag>Simulated email & text</SimTag>}>
              <div className="stack-sm">
                {sentNotes.slice(0, 4).map((n) => (
                  <SimulatedMessage key={n.id} n={n} />
                ))}
              </div>
            </Panel>
          )}
        </div>

        <div className="stack">
          <Panel title="Totals">
            <div className="stack-sm">
              <Row label="Subtotal" value={fmtMoney(s.subtotalCents)} />
              {(inv.taxRatePct > 0 || s.taxCents > 0) && <Row label={<>Tax {inv.taxRatePct}% <span className="muted small">({state.settings.tax.label})</span></>} value={fmtMoney(s.taxCents)} />}
              <Row label={<strong>Total</strong>} value={<strong>{fmtMoney(s.totalCents)}</strong>} />
              <hr className="divider" />
              {s.payments.length === 0 && <p className="muted small">No payments yet.</p>}
              {s.payments.map((p) => (
                <div key={p.id} className="row-between small" style={{ alignItems: "flex-start" }}>
                  <div>
                    <div className="strong">{p.target.kind === "deposit" ? "Deposit credit" : "Payment"} · {PAYMENT_METHOD_LABEL[p.method]}{p.checkNumber ? ` #${p.checkNumber}` : ""}</div>
                    <div className="muted">{fmtDate(p.receivedOn, { year: true })} · {p.recordedBy === "system" ? "verified online payment" : `recorded by ${byId(state.users, p.recordedBy)?.name} ${fmtInstant(p.recordedAt)}`}</div>
                    {p.reference && !p.provider && <div className="muted">{p.reference}</div>}
                    <ProviderLine payment={p} />
                    <SyncBadge recordKey={`payment:${p.id}`} plan={plan} compact />
                  </div>
                  <div className="row">
                    <span className="num" style={{ whiteSpace: "nowrap" }}>−{fmtMoney(p.amountCents)}</span>
                    {p.source === "manual" && <Button size="sm" variant="ghost" icon={faBan} aria-label="Void payment" onClick={() => { setVoidReason(""); setVoidId(p.id); }} />}
                  </div>
                </div>
              ))}
              <hr className="divider" />
              <Row label={<strong>{s.balanceCents <= 0 ? "Paid in full" : "Balance due"}</strong>} value={<strong style={{ fontSize: 20, color: s.balanceCents > 0 ? "var(--brand)" : "var(--ok)" }}>{fmtMoney(Math.max(0, s.balanceCents))}</strong>} />
            </div>
          </Panel>
          <Panel title="Bill to" sub={customer.billing.contactName}>
            <div className="stack-sm">
              <AddressBlock address={customer.billing.address} directions={false} />
              <div className="small">{customer.billing.email} · {customer.billing.phone}</div>
              <div className="micro">Service address</div>
              <div className="small">{property.label}: {property.address.line1}, {property.address.city}</div>
              {job && <Link className="link small" to={`/jobs/${job.id}`}>Job #{job.number}: {job.title}</Link>}
            </div>
          </Panel>
        </div>
      </div>

      <PaymentForm open={payOpen} onClose={() => setPayOpen(false)} target={{ kind: "invoice", invoiceId: inv.id }} balanceCents={s.balanceCents} />
      <CatalogPicker open={catalogOpen} onClose={() => setCatalogOpen(false)} showPrices title="Add from catalog" onPick={async (catalogItemId, quantity) => { if (await run(A.addInvoiceLine, { invoiceId: inv.id, line: { catalogItemId, quantity } })) setCatalogOpen(false); }} />
      <CustomLineModal open={customOpen} onClose={() => setCustomOpen(false)} invoiceId={inv.id} />
      <SendModal open={sendOpen} onClose={() => setSendOpen(false)} invoice={inv} onSent={(ids) => { setSendOpen(false); setSentIds(ids); }} />
      <Modal open={!!sentIds} onClose={() => setSentIds(null)} title="Invoice sent" sub="Here's what the customer received">
        <div className="stack-sm">
          {state.notifications.filter((n) => sentIds?.includes(n.id)).map((n) => (
            <SimulatedMessage key={n.id} n={n} />
          ))}
        </div>
      </Modal>
      <Modal open={!!voidId} onClose={() => setVoidId(null)} title="Void this payment?" sub="Use this to correct a mistaken entry. It stays in the ledger, marked void." footer={<><Button onClick={() => setVoidId(null)}>Cancel</Button><Button variant="danger" disabled={!voidReason.trim()} onClick={async () => { if (await run(A.voidPayment, { paymentId: voidId!, reason: voidReason }, { success: "Payment voided" })) setVoidId(null); }}>Void payment</Button></>}>
        <Field label="Reason">{(fid) => <input id={fid} className="input" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="e.g. Entered twice" />}</Field>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="row-between">
      <span>{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}

function LineRow({ inv, line, editable }: { inv: Invoice; line: LineItem; editable: boolean }) {
  const { run } = useDemo();
  const [price, setPrice] = useState(centsToInput(line.unitPriceCents));
  const amount = lineAmount(line.unitPriceCents, line.quantity);
  return (
    <tr className={line.billable ? "" : "included"}>
      <td>
        <div className="strong" style={{ color: "var(--text)" }}>{line.description}</div>
        <div className="muted small">{line.source === "material" ? "From job materials" : line.source === "approval" ? "Approved onsite" : line.source === "quote" ? "From approved quote" : line.source === "agreement" ? "Agreement" : "Added"}{line.taxable ? " · taxable" : ""}</div>
      </td>
      <td>{editable && !line.jobMaterialId ? <input className="input input-sm num" type="number" min={0.25} step={0.25} defaultValue={line.quantity} onBlur={(e) => Number(e.target.value) !== line.quantity && run(A.updateInvoiceLine, { invoiceId: inv.id, lineId: line.id, patch: { quantity: Number(e.target.value) } })} aria-label="Quantity" /> : `${line.quantity} ${line.unit}`}</td>
      <td className="r">
        {editable ? (
          <div className="money-input">
            <input className="input input-sm num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} onBlur={() => { const c = parseMoney(price); if (c !== null && c !== line.unitPriceCents) run(A.updateInvoiceLine, { invoiceId: inv.id, lineId: line.id, patch: { unitPriceCents: c } }); }} aria-label="Unit price" />
          </div>
        ) : (
          fmtMoney(line.unitPriceCents)
        )}
      </td>
      <td>
        {editable ? (
          <select className="select input-sm" value={line.billable ? "billable" : "included"} onChange={(e) => run(A.updateInvoiceLine, { invoiceId: inv.id, lineId: line.id, patch: { billable: e.target.value === "billable" } })} aria-label="Billable or included">
            <option value="billable">Billable</option>
            <option value="included">Included</option>
          </select>
        ) : (
          <Chip tone={line.billable ? undefined : "ok"}>{line.billable ? "Billable" : "Included"}</Chip>
        )}
      </td>
      <td className="r">{line.billable ? fmtMoney(amount) : <span className="muted">Included</span>}</td>
      {editable && <td>{!line.jobMaterialId && <Button size="sm" variant="ghost" icon={faTrash} aria-label="Remove line" onClick={() => run(A.removeInvoiceLine, { invoiceId: inv.id, lineId: line.id })} />}</td>}
    </tr>
  );
}

function CustomLineModal({ open, onClose, invoiceId }: { open: boolean; onClose: () => void; invoiceId: string }) {
  const { run } = useDemo();
  const [desc, setDesc] = useState("");
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState("");
  const [taxable, setTaxable] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Custom line" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { const c = parseMoney(price); if (c === null) return; if (await run(A.addInvoiceLine, { invoiceId, line: { description: desc, quantity: qty, unitPriceCents: c, taxable } })) { setDesc(""); setPrice(""); onClose(); } }}>Add line</Button></>}>
      <div className="stack">
        <Field label="Description">{(id) => <input id={id} className="input" value={desc} onChange={(e) => setDesc(e.target.value)} />}</Field>
        <div className="form-grid">
          <Field label="Quantity">{(id) => <input id={id} className="input" type="number" min={0.25} step={0.25} value={qty} onChange={(e) => setQty(Number(e.target.value))} />}</Field>
          <Field label="Unit price">{(id) => <MoneyInput id={id} value={price} onChange={setPrice} />}</Field>
        </div>
        <label className="check-inline"><input type="checkbox" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} /> Taxable (demo rate)</label>
      </div>
    </Modal>
  );
}

function SendModal({ open, onClose, invoice, onSent }: { open: boolean; onClose: () => void; invoice: Invoice; onSent: (ids: string[]) => void }) {
  const { state, today, run } = useDemo();
  const customer = byId(state.customers, invoice.customerId)!;
  const s = summarizeInvoice(invoice, state.payments, today, state.settings.invoices.overdueAfterDays);
  const photos = invoice.jobId ? state.photos.filter((p) => p.jobId === invoice.jobId && p.onInvoice).length : 0;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={invoice.status === "draft" ? "Send this invoice?" : "Resend this invoice?"}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={faPaperPlane} onClick={async () => { const r = await run(A.sendInvoice, { invoiceId: invoice.id }); if (r) onSent(r.notificationIds); }}>Send (simulated)</Button></>}
    >
      <div className="stack">
        <KV
          items={[
            ["To", `${customer.billing.contactName} · ${[customer.notify.email && customer.billing.email, customer.notify.sms && customer.billing.phone].filter(Boolean).join(" · ")}`],
            ["Amount due", fmtMoney(s.balanceCents)],
            ["Due", "On receipt"],
            ["Attachment", invoice.kind === "agreement" ? "Portal payment link (no PDF)" : `${invoice.number}.pdf${photos ? ` with ${photos} completion photo${photos === 1 ? "" : "s"}` : ""}`],
            ["Includes", "Portal link to view and pay (card / Cash App Pay simulated, Venmo instructions)"],
          ]}
        />
        <Callout>In production this emails the PDF and texts the portal link. In the demo you'll see the simulated email and can download the attached PDF.</Callout>
      </div>
    </Modal>
  );
}
