import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { faCalendarPlus, faComments, faPaperPlane, faArrowUpRightFromSquare, faPen, faPlus, faHandshake } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { HvacSystem, Property } from "../domain/types";
import { fmtDate } from "../domain/time";
import { fmtMoney } from "../domain/money";
import { summarizeInvoice, INVOICE_STATUS_LABEL, quoteState, currentVersion, computeTotals } from "../domain/billing";
import { agreementSummary, primaryVisit, unreadConversations } from "../data/selectors";
import { AppointmentForm } from "../components/AppointmentForm";
import { AgreementModal, BillingModal, PropertyModal, SystemModal } from "../components/CustomerForms";
import { AddressBlock, JobStatusChip, KindChip, PhoneLink, TeamNotes, visitSummary, warrantyText } from "../components/common";
import { PhotoGallery } from "../components/PhotoGallery";
import { SimulatedMessage } from "../components/SimulatedDelivery";
import { Button, Chip, Empty, KV, Modal, PageHeader, Panel, PrivateTag } from "../ui/components";

export default function CustomerDetail() {
  const { id } = useParams();
  const { state, today, run, me } = useDemo();
  const navigate = useNavigate();
  const customer = byId(state.customers, id);
  const [appt, setAppt] = useState<{ propertyId?: string } | null>(null);
  const [billingOpen, setBillingOpen] = useState(false);
  const [propEdit, setPropEdit] = useState<{ property?: Property } | null>(null);
  const [sysEdit, setSysEdit] = useState<{ propertyId: string; system?: HvacSystem } | null>(null);
  const [agreementFor, setAgreementFor] = useState<string | null>(null);
  const [sent, setSent] = useState<string[] | null>(null);
  if (!customer) return <Empty title="Customer not found" action={<Button to="/customers">Customers</Button>} />;
  const properties = state.properties.filter((p) => p.customerId === customer.id);
  const invoices = state.invoices.filter((i) => i.customerId === customer.id && i.status !== "void");
  const quotes = state.quotes.filter((q) => q.customerId === customer.id);
  const convos = state.conversations.filter((c) => c.customerId === customer.id).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  const unread = new Set(me ? unreadConversations(state, me.id).map((c) => c.id) : []);

  const openPortal = async () => {
    await run(A.setSession, { session: { kind: "customer", customerId: customer.id } });
    navigate(`/portal/${customer.portalToken}`);
  };

  return (
    <div className="stack">
      <PageHeader
        back={{ to: "/customers", label: "Customers" }}
        title={customer.name}
        sub={<span className="row wrap">{customer.kind === "commercial" && <Chip tone="info">Commercial</Chip>}<PhoneLink phone={customer.billing.phone} /> <span className="muted">{customer.billing.email}</span></span>}
        actions={
          <>
            <Button icon={faCalendarPlus} variant="primary" onClick={() => setAppt({})}>New appointment</Button>
            <Button icon={faComments} to={convos[0] ? `/messages/${convos[0].id}` : `/messages?new=${customer.id}`}>Message</Button>
            <Button icon={faPaperPlane} onClick={async () => { const r = await run(A.sendPortalLink, { customerId: customer.id }, { success: "Portal link sent (simulated)" }); if (r) setSent(r.notificationIds); }}>Send portal link</Button>
            <Button icon={faArrowUpRightFromSquare} variant="ghost" onClick={openPortal}>View as customer</Button>
          </>
        }
      />

      <div className="grid-2">
        <div className="stack">
          {properties.map((p) => (
            <PropertyPanel key={p.id} property={p} onAppt={() => setAppt({ propertyId: p.id })} onEdit={() => setPropEdit({ property: p })} onSystem={(system) => setSysEdit({ propertyId: p.id, system })} onAgreement={() => setAgreementFor(p.id)} />
          ))}
          <div>
            <Button icon={faPlus} onClick={() => setPropEdit({})}>Add another property</Button>
          </div>
        </div>
        <div className="stack">
          <Panel title="Billing contact" sub="Separate from service addresses" actions={<Button size="sm" icon={faPen} onClick={() => setBillingOpen(true)}>Edit</Button>}>
            <KV
              items={[
                ["Contact", customer.billing.contactName],
                ["Phone", <PhoneLink key="p" phone={customer.billing.phone} />],
                ["Email", customer.billing.email],
                ["Address", <AddressBlock key="a" address={customer.billing.address} directions={false} />],
                ["Notifications", [customer.notify.email && "Email", customer.notify.sms && "Text"].filter(Boolean).join(" + ") || "Off"],
              ]}
            />
            {customer.teamNote && <p className="small" style={{ marginTop: 10 }}><PrivateTag /> {customer.teamNote}</p>}
          </Panel>
          <Panel title="Invoices & quotes" flush>
            {invoices.length + quotes.length === 0 ? (
              <Empty title="None yet" />
            ) : (
              <ul className="list">
                {invoices.map((i) => {
                  const s = summarizeInvoice(i, state.payments, today, state.settings.invoices.overdueAfterDays);
                  return (
                    <li key={i.id}>
                      <Link to={`/invoices/${i.id}`} className="list-item">
                        <div className="grow">
                          <div className="list-title">{i.number} · {i.kind}</div>
                          <div className="list-sub">{i.issuedOn ? `Issued ${fmtDate(i.issuedOn)}` : "Draft"} · total {fmtMoney(s.totalCents)}</div>
                        </div>
                        <Chip tone={s.status === "paid" ? "ok" : s.status === "overdue" ? "bad" : s.status === "draft" ? undefined : "warn"}>{INVOICE_STATUS_LABEL[s.status]}{s.balanceCents > 0 && s.status !== "draft" ? ` · ${fmtMoney(s.balanceCents)}` : ""}</Chip>
                      </Link>
                    </li>
                  );
                })}
                {quotes.map((q) => (
                  <li key={q.id}>
                    <Link to={`/quotes/${q.id}`} className="list-item">
                      <div className="grow">
                        <div className="list-title">{q.number} · {q.title}</div>
                        <div className="list-sub">v{currentVersion(q).version} · {fmtMoney(computeTotals(currentVersion(q).lineItems, currentVersion(q).taxRatePct).totalCents)}</div>
                      </div>
                      <Chip tone={quoteState(q, today) === "approved" ? "ok" : quoteState(q, today).includes("expired") ? "bad" : "info"}>Quote · {quoteState(q, today).replace("-", " ")}</Chip>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Portal conversations" flush actions={<Button size="sm" to={`/messages?new=${customer.id}`} icon={faPlus}>New</Button>}>
            {convos.length === 0 ? (
              <Empty title="No conversations" />
            ) : (
              <ul className="list">
                {convos.map((c) => (
                  <li key={c.id}>
                    <Link to={`/messages/${c.id}`} className="list-item">
                      {unread.has(c.id) && <span className="unread-dot" />}
                      <div className="grow">
                        <div className="list-title">{c.subject}</div>
                        <div className="list-sub">{c.propertyId ? byId(state.properties, c.propertyId)?.label : "General"}{c.jobId ? ` · job #${byId(state.jobs, c.jobId)?.number}` : ""}</div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <AppointmentForm open={!!appt} onClose={() => setAppt(null)} preset={{ customerId: customer.id, propertyId: appt?.propertyId ?? (properties.length === 1 ? properties[0].id : undefined) }} />
      <BillingModal open={billingOpen} onClose={() => setBillingOpen(false)} customer={customer} />
      <PropertyModal open={!!propEdit} onClose={() => setPropEdit(null)} customerId={customer.id} property={propEdit?.property} />
      {sysEdit && <SystemModal open onClose={() => setSysEdit(null)} propertyId={sysEdit.propertyId} system={sysEdit.system} />}
      {agreementFor && <AgreementModal open onClose={() => setAgreementFor(null)} customerId={customer.id} propertyId={agreementFor} />}
      <Modal open={!!sent} onClose={() => setSent(null)} title="Portal link sent" sub="What the customer receives">
        <div className="stack-sm">
          {state.notifications.filter((n) => sent?.includes(n.id)).map((n) => (
            <SimulatedMessage key={n.id} n={n} />
          ))}
        </div>
      </Modal>
    </div>
  );
}

function PropertyPanel({ property, onAppt, onEdit, onSystem, onAgreement }: { property: Property; onAppt: () => void; onEdit: () => void; onSystem: (s?: HvacSystem) => void; onAgreement: () => void }) {
  const { state, today } = useDemo();
  const systems = state.systems.filter((s) => s.propertyId === property.id && !s.retired);
  const agreements = state.agreements.filter((a) => a.propertyId === property.id);
  const jobs = state.jobs.filter((j) => j.propertyId === property.id).sort((a, b) => (primaryVisit(state, b.id)?.start ?? b.createdAt).localeCompare(primaryVisit(state, a.id)?.start ?? a.createdAt));
  const photos = state.photos.filter((p) => p.propertyId === property.id);
  return (
    <Panel
      title={<><span>{property.label}</span></>}
      sub={`${property.address.line1}, ${property.address.city}`}
      actions={
        <>
          <Button size="sm" icon={faCalendarPlus} onClick={onAppt}>Appointment</Button>
          <Button size="sm" icon={faHandshake} onClick={onAgreement}>Agreement</Button>
          <Button size="sm" variant="ghost" icon={faPen} onClick={onEdit} aria-label={`Edit ${property.label}`} />
        </>
      }
    >
      <div className="stack">
        <div className="grid-2-even">
          <AddressBlock address={property.address} />
          <div>
            <div className="micro">Site contact</div>
            <div>{property.siteContact.name || "—"}</div>
            <PhoneLink phone={property.siteContact.phone} />
          </div>
        </div>
        <TeamNotes property={property} />

        <div>
          <div className="row-between" style={{ marginBottom: 6 }}>
            <span className="micro">Equipment</span>
            <Button size="sm" variant="ghost" icon={faPlus} onClick={() => onSystem()}>Add</Button>
          </div>
          {systems.length === 0 ? (
            <p className="muted small">No equipment recorded.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>System</th>
                    <th>Brand / model / serial</th>
                    <th>Installed</th>
                    <th>Warranty</th>
                  </tr>
                </thead>
                <tbody>
                  {systems.map((s) => {
                    const w = warrantyText(s, today);
                    const installJob = s.installJobId ? byId(state.jobs, s.installJobId) : undefined;
                    return (
                      <tr key={s.id} className="clickable" onClick={() => onSystem(s)}>
                        <td><div className="strong">{s.name}</div><div className="muted small">{s.type}</div></td>
                        <td>{s.brand} {s.model}<div className="muted small">S/N {s.serial || "—"}</div></td>
                        <td>{s.installDate ? fmtDate(s.installDate, { year: true }) : "—"}{installJob && <div className="small"><Link className="link" to={`/jobs/${installJob.id}`} onClick={(e) => e.stopPropagation()}>Install job #{installJob.number}</Link></div>}</td>
                        <td><Chip tone={w.tone}>{w.text}</Chip>{s.warrantyNotes && <div className="muted small" style={{ marginTop: 4 }}>{s.warrantyNotes}</div>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {agreements.length > 0 && (
          <div>
            <div className="micro" style={{ marginBottom: 6 }}>Maintenance agreements</div>
            {agreements.map((a) => {
              const s = agreementSummary(state, a, today);
              return (
                <Link key={a.id} to={`/agreements/${a.id}`} className="check" style={{ marginBottom: 6 }}>
                  <div className="grow">
                    <div className="strong">{a.number} · {a.systemIds.length} system{a.systemIds.length === 1 ? "" : "s"} · {fmtMoney(s.term?.priceCents ?? s.pendingTerm?.priceCents ?? 0)}/yr</div>
                    <div className="muted small">{s.term?.endDate ? `Term ends ${fmtDate(s.term.endDate, { year: true })}` : "Starts when paid"} · {s.visits.filter((v) => v.visit?.status === "scheduled").length} upcoming visit(s)</div>
                  </div>
                  <Chip tone={s.status === "active" ? "ok" : s.status === "awaiting-payment" ? "warn" : s.status === "ended" ? undefined : "brand"}>{s.statusLabel}</Chip>
                </Link>
              );
            })}
          </div>
        )}

        <div>
          <div className="micro" style={{ marginBottom: 6 }}>Work at this property</div>
          {jobs.length === 0 ? (
            <p className="muted small">No jobs yet.</p>
          ) : (
            <ul className="list" style={{ border: "1px solid var(--line)", borderRadius: "var(--radius)" }}>
              {jobs.map((j) => {
                const v = primaryVisit(state, j.id);
                return (
                  <li key={j.id}>
                    <Link to={`/jobs/${j.id}`} className="list-item">
                      <div className="grow">
                        <div className="list-title">#{j.number} {j.title}</div>
                        <div className="list-sub">{v ? visitSummary(v) : "—"}</div>
                      </div>
                      <KindChip kind={j.kind} />
                      <JobStatusChip state={state} job={j} today={today} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {photos.length > 0 && (
          <details>
            <summary className="micro" style={{ cursor: "pointer" }}>Photos at this property ({photos.length})</summary>
            <div style={{ marginTop: 8 }}>
              <PhotoGallery photos={photos} propertyId={property.id} allowUpload={false} />
            </div>
          </details>
        )}
        {jobs.length === 0 && agreements.length === 0 && <p className="muted small">Tip: use Appointment or Agreement above — this property's address and equipment fill in automatically.</p>}
      </div>
    </Panel>
  );
}

