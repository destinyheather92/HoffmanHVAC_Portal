import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { faDiamondTurnRight, faPhone, faLock } from "@fortawesome/free-solid-svg-icons";
import type { AppState } from "../domain/state";
import { byId } from "../domain/state";
import type { Address, Job, Property, Visit } from "../domain/types";
import { fmtDateTimeLocal, fmtRange, relativeDay, fmtDuration, fmtDate } from "../domain/time";
import { JOB_KIND_LABEL } from "../domain/reminders";
import { jobStatus } from "../data/selectors";
import { Chip, Icon, PrivateTag } from "../ui/components";

export const addressLine = (a: Address) => `${a.line1}${a.line2 ? `, ${a.line2}` : ""}, ${a.city}, ${a.state} ${a.zip}`;

export function directionsUrl(a: Address) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addressLine(a))}`;
}

export function AddressBlock({ address, directions = true }: { address: Address; directions?: boolean }) {
  return (
    <div className="row wrap" style={{ alignItems: "flex-start" }}>
      <div className="grow">
        <div>{address.line1}</div>
        <div className="muted small">
          {address.city}, {address.state} {address.zip}
        </div>
      </div>
      {directions && (
        <a className="btn btn-sm" href={directionsUrl(address)} target="_blank" rel="noreferrer">
          <Icon icon={faDiamondTurnRight} /> Directions
        </a>
      )}
    </div>
  );
}

export function PhoneLink({ phone, label }: { phone: string; label?: string }) {
  if (!phone) return <span className="muted">—</span>;
  return (
    <a className="link" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
      <Icon icon={faPhone} /> {label ?? phone}
    </a>
  );
}

export function JobStatusChip({ state, job, today }: { state: AppState; job: Job; today: string }) {
  const s = jobStatus(state, job, today);
  return <Chip tone={s.tone}>{s.label}</Chip>;
}

export function KindChip({ kind }: { kind: Job["kind"] }) {
  return <Chip tone={kind === "maintenance" ? "ok" : kind === "repair" ? "brand" : "info"}>{JOB_KIND_LABEL[kind]}</Chip>;
}

export function VisitWhen({ visit, today }: { visit?: Visit; today: string }) {
  if (!visit) return <span className="muted">Not scheduled</span>;
  if (visit.status === "needs-scheduling") return <Chip tone="warn">Needs scheduling</Chip>;
  if (!visit.start) return <span className="muted">—</span>;
  const d = visit.start.slice(0, 10);
  return (
    <span>
      <span className="strong">{relativeDay(d, today)}</span>
      {relativeDay(d, today).startsWith("In ") || relativeDay(d, today).endsWith("ago") ? ` (${fmtDate(d)})` : ""} · {fmtRange(visit.start, visit.durationMin)}
    </span>
  );
}

export function visitSummary(v: Visit): string {
  if (v.status === "needs-scheduling") return "Needs scheduling";
  if (!v.start) return "—";
  return `${fmtDateTimeLocal(v.start, { weekday: true, year: true })} · ${fmtDuration(v.durationMin)}`;
}

export function TeamNotes({ property, extra }: { property: Property; extra?: ReactNode }) {
  const t = property.team;
  const items: [string, string][] = [];
  if (t.gateCode) items.push(["Gate / door code", t.gateCode]);
  if (t.pets) items.push(["Pets", t.pets]);
  if (t.access) items.push(["Access", t.access]);
  if (t.notes) items.push(["Notes", t.notes]);
  if (!items.length && !extra) return null;
  return (
    <div className="team-notes">
      <div className="row-between" style={{ marginBottom: 4 }}>
        <PrivateTag>Team only — never shown to the customer</PrivateTag>
      </div>
      <dl className="kv">
        {items.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {extra}
    </div>
  );
}

export function CustomerLink({ state, customerId }: { state: AppState; customerId: string }) {
  const c = byId(state.customers, customerId);
  return c ? <Link className="link" to={`/customers/${c.id}`}>{c.name}</Link> : null;
}

export function PrivateLabel() {
  return (
    <span className="muted small">
      <Icon icon={faLock} /> private
    </span>
  );
}

export function warrantyText(s: { warrantyStart?: string; warrantyEnd?: string }, today: string): { text: string; tone: "ok" | "warn" | undefined } {
  if (!s.warrantyEnd) return { text: s.warrantyStart ? `Warranty from ${fmtDate(s.warrantyStart, { year: true })}, end date not recorded` : "Warranty not recorded", tone: undefined };
  if (s.warrantyEnd >= today) return { text: `Warranty through ${fmtDate(s.warrantyEnd, { year: true })} (as recorded)`, tone: "ok" };
  return { text: `Warranty ended ${fmtDate(s.warrantyEnd, { year: true })}`, tone: "warn" };
}
