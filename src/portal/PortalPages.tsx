import { useState } from "react";
import { Link } from "react-router-dom";
import { faArrowRight, faCalendarDays } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import { usePortal } from "./PortalApp";
import { fmtDate, fmtDateTimeLocal, fmtInstant, fmtRange, relativeDay } from "../domain/time";
import { fmtMoney } from "../domain/money";
import { JOB_KIND_LABEL } from "../domain/reminders";
import { INVOICE_STATUS_LABEL, describeDeposit } from "../domain/billing";
import { AGREEMENT_STATUS_LABEL } from "../domain/agreements";
import { PhotoThumb, STAGE_LABEL } from "../components/PhotoGallery";
import { warrantyText } from "../components/common";
import { Callout, Chip, Empty, Icon, Modal, Panel } from "../ui/components";

export function PortalHome() {
  const { pv, base } = usePortal();
  const { nowLocal, today } = useDemo();
  const upcoming = pv.visits.filter((v) => v.status === "scheduled" && v.start && v.start >= nowLocal.slice(0, 10)).sort((a, b) => a.start!.localeCompare(b.start!));
  const toApprove = pv.quotes.filter((q) => q.status === "sent");
  const depositsDue = pv.quotes.filter((q) => q.status === "approved" && q.depositCents > q.depositPaidCents);
  const due = pv.invoices.filter((i) => i.balanceCents > 0);
  const unread = pv.conversations.filter((c) => c.unread);
  return (
    <div className="stack">
      <h1 className="page-title display">Hi, {pv.customer.billing.contactName.split(" ")[0]}</h1>
      {upcoming[0] ? (
        <div className="portal-hero">
          <div className="micro" style={{ color: "var(--text-on-dark-2)" }}>Next visit</div>
          <h2>{relativeDay(upcoming[0].start!.slice(0, 10), today)} · {fmtRange(upcoming[0].start!, upcoming[0].durationMin)}</h2>
          <p>{JOB_KIND_LABEL[upcoming[0].kind]} at {pv.properties.find((p) => p.id === upcoming[0].propertyId)?.address.line1} · {fmtDate(upcoming[0].start!.slice(0, 10), { weekday: true, long: true, year: true })}</p>
          {upcoming[0].notices.map((n) => (
            <p key={n.at} className="small" style={{ marginTop: 6 }}>Update {fmtInstant(n.at)}: {n.text}</p>
          ))}
        </div>
      ) : (
        <Callout title="No upcoming visits">Message us anytime to set one up.</Callout>
      )}
      {(toApprove.length > 0 || depositsDue.length > 0 || due.length > 0 || unread.length > 0) && (
        <Panel title="Needs your attention" flush>
          {toApprove.map((q) => (
            <Link key={q.id} to={`${base}/quotes/${q.id}`} className="queue-item">
              <div className="grow"><div className="list-title">Quote to review: {q.title}</div><div className="list-sub">{fmtMoney(q.totalCents)} · valid through {fmtDate(q.expiresOn, { year: true })}</div></div>
              <Icon icon={faArrowRight} />
            </Link>
          ))}
          {depositsDue.map((q) => (
            <Link key={q.id} to={`${base}/quotes/${q.id}`} className="queue-item">
              <div className="grow"><div className="list-title">Deposit due: {q.title}</div><div className="list-sub">{fmtMoney(q.depositCents - q.depositPaidCents)} ({describeDeposit(q.deposit).toLowerCase()})</div></div>
              <Icon icon={faArrowRight} />
            </Link>
          ))}
          {due.map((i) => (
            <Link key={i.id} to={`${base}/invoices/${i.id}`} className="queue-item">
              <div className="grow"><div className="list-title">{i.kind === "agreement" ? "Maintenance agreement payment" : `Invoice ${i.number}`}</div><div className="list-sub">{fmtMoney(i.balanceCents)} due on receipt</div></div>
              <Icon icon={faArrowRight} />
            </Link>
          ))}
          {unread.map((c) => (
            <Link key={c.id} to={`${base}/messages/${c.id}`} className="queue-item">
              <span className="unread-dot" />
              <div className="grow"><div className="list-title">New message: {c.subject}</div></div>
              <Icon icon={faArrowRight} />
            </Link>
          ))}
        </Panel>
      )}
      {pv.agreements.length > 0 && (
        <Panel title="Maintenance agreements" flush>
          {pv.agreements.map((a) => {
            const t = [...a.terms].reverse().find((x) => x.status === "active") ?? a.terms[0];
            return (
              <div key={a.id} className="queue-item">
                <div className="grow">
                  <div className="list-title">{a.number} · {pv.properties.find((p) => p.id === a.propertyId)?.label}</div>
                  <div className="list-sub">{a.systemIds.length} system{a.systemIds.length === 1 ? "" : "s"} · {fmtMoney(t?.priceCents ?? 0)}/year · 2 visits{t?.endDate ? ` · renews ${fmtDate(t.endDate, { year: true })}` : ""}</div>
                </div>
                <Chip tone={a.status === "active" ? "ok" : "warn"}>{AGREEMENT_STATUS_LABEL[a.status]}</Chip>
              </div>
            );
          })}
        </Panel>
      )}
    </div>
  );
}

export function PortalAppointments() {
  const { pv } = usePortal();
  const { today } = useDemo();
  const sorted = [...pv.visits].sort((a, b) => (b.start ?? "9").localeCompare(a.start ?? "9"));
  const upcoming = sorted.filter((v) => v.status === "scheduled" && v.start && v.start.slice(0, 10) >= today).reverse();
  const waiting = sorted.filter((v) => v.status === "needs-scheduling");
  const past = sorted.filter((v) => v.status === "completed" || (v.start && v.start.slice(0, 10) < today));
  const Row = ({ v }: { v: (typeof pv.visits)[number] }) => (
    <div className="queue-item">
      <Icon icon={faCalendarDays} className="muted" />
      <div className="grow">
        <div className="list-title">{v.start ? fmtDateTimeLocal(v.start, { weekday: true, year: true }) : "Being scheduled"}{v.start ? ` · ${fmtRange(v.start, v.durationMin)}` : ""}</div>
        <div className="list-sub">{v.title} · {pv.properties.find((p) => p.id === v.propertyId)?.address.line1}</div>
        {v.notices.map((n) => <div key={n.at} className="list-sub">Update: {n.text}</div>)}
      </div>
      {v.status === "completed" && <Chip tone="ok">Done</Chip>}
    </div>
  );
  return (
    <div className="stack">
      <h1 className="page-title display">Visits</h1>
      <Panel title="Upcoming" flush>{upcoming.length ? upcoming.map((v) => <Row key={v.id} v={v} />) : <Empty title="Nothing scheduled" />}</Panel>
      {waiting.length > 0 && <Panel title="We'll schedule these with you" flush>{waiting.map((v) => <Row key={v.id} v={v} />)}</Panel>}
      <Panel title="Past visits" flush>{past.length ? past.map((v) => <Row key={v.id} v={v} />) : <Empty title="No past visits yet" />}</Panel>
      <p className="muted small">Appointment times are exact. If we're running late we'll send an update here and by text — your appointment itself isn't changed without asking you.</p>
    </div>
  );
}

export function PortalBilling() {
  const { pv, base } = usePortal();
  return (
    <div className="stack">
      <h1 className="page-title display">Billing</h1>
      <Panel title="Quotes" flush>
        {pv.quotes.length === 0 ? <Empty title="No quotes" /> : pv.quotes.map((q) => (
          <Link key={q.id} to={`${base}/quotes/${q.id}`} className="queue-item">
            <div className="grow">
              <div className="list-title">{q.title}</div>
              <div className="list-sub">{q.number} · {fmtMoney(q.totalCents)}{q.status === "sent" ? ` · valid through ${fmtDate(q.expiresOn, { year: true })}` : ""}</div>
            </div>
            <Chip tone={q.status === "approved" ? "ok" : q.status === "expired" ? "bad" : "info"}>{q.status === "sent" ? "Ready to approve" : q.status}</Chip>
          </Link>
        ))}
      </Panel>
      <Panel title="Invoices" flush>
        {pv.invoices.length === 0 ? <Empty title="No invoices" /> : pv.invoices.map((i) => (
          <Link key={i.id} to={`${base}/invoices/${i.id}`} className="queue-item">
            <div className="grow">
              <div className="list-title">{i.kind === "agreement" ? "Maintenance agreement" : `Invoice ${i.number}`}</div>
              <div className="list-sub">Issued {fmtDate(i.issuedOn, { year: true })} · total {fmtMoney(i.totalCents)}</div>
            </div>
            <span className="strong num">{i.balanceCents > 0 ? `${fmtMoney(i.balanceCents)} due` : ""}</span>
            <Chip tone={i.status === "paid" ? "ok" : i.status === "overdue" ? "bad" : "warn"}>{INVOICE_STATUS_LABEL[i.status]}</Chip>
          </Link>
        ))}
      </Panel>
    </div>
  );
}

export function PortalHomeInfo() {
  const { pv } = usePortal();
  const { today } = useDemo();
  const [open, setOpen] = useState<(typeof pv.photos)[number] | null>(null);
  return (
    <div className="stack">
      <h1 className="page-title display">My equipment</h1>
      {pv.properties.map((p) => {
        const systems = pv.systems.filter((s) => s.propertyId === p.id);
        const history = pv.serviceHistory.filter((h) => h.propertyId === p.id).sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
        const photos = pv.photos.filter((ph) => ph.propertyId === p.id);
        return (
          <Panel key={p.id} title={p.label} sub={`${p.address.line1}, ${p.address.city}, ${p.address.state} ${p.address.zip}`}>
            <div className="stack">
              {systems.length === 0 ? <p className="muted">No equipment on file.</p> : (
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>System</th><th>Brand / model</th><th>Serial</th><th>Installed</th><th>Warranty</th></tr></thead>
                    <tbody>
                      {systems.map((s) => {
                        const w = warrantyText(s, today);
                        return (
                          <tr key={s.id}><td className="strong">{s.name}<div className="muted small">{s.type}</div></td><td>{s.brand} {s.model}</td><td>{s.serial}</td><td>{s.installDate ? fmtDate(s.installDate, { year: true }) : "—"}</td><td><Chip tone={w.tone}>{w.text}</Chip></td></tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {history.length > 0 && (
                <div>
                  <div className="micro" style={{ marginBottom: 6 }}>Service history</div>
                  {history.map((h) => (
                    <div key={h.id} className="small" style={{ marginBottom: 4 }}><strong>{fmtDate(h.completedAt?.slice(0, 10), { year: true })}</strong> · {h.title} — {h.description}</div>
                  ))}
                </div>
              )}
              {photos.length > 0 && (
                <div>
                  <div className="micro" style={{ marginBottom: 6 }}>Photos shared with you</div>
                  <div className="photo-grid">
                    {photos.map((ph) => (
                      <div key={ph.id} className="photo-card">
                        <PhotoThumb photo={ph} onOpen={() => setOpen(ph)} />
                        <div className="photo-meta"><span className="photo-caption">{ph.caption || "Photo"}</span><span className="muted small">{STAGE_LABEL[ph.stage]} · {fmtDate(ph.uploadedAt.slice(0, 10))}</span></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Panel>
        );
      })}
      <Modal open={!!open} onClose={() => setOpen(null)} wide title={open?.caption || "Photo"}>
        {open && <div className="lightbox"><PhotoThumb photo={open} /></div>}
      </Modal>
    </div>
  );
}
