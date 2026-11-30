import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { faPlus, faTrash, faBoxArchive, faRotateLeft, faFlag } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { CatalogItem, RenewalAnchorRule, Settings as S } from "../domain/types";
import { RENEWAL_RULE_LABEL } from "../domain/agreements";
import { centsToInput, fmtMoney, parseMoney } from "../domain/money";
import { fmtDate } from "../domain/time";
import { Button, Chip, Field, Icon, MoneyInput, PageHeader, Panel, Switch, Tabs } from "../ui/components";
import { AddressFields } from "../components/CustomerForms";
import { useToast } from "../ui/Toast";
import IntegrationsSettings from "./Integrations";
import { useIntegrations } from "../integrations/IntegrationsProvider";

const Review = () => (
  <Chip tone="warn" title="Labeled default — confirm before production">
    <Icon icon={faFlag} /> Review before production
  </Chip>
);

export default function Settings() {
  const { tab = "business" } = useParams();
  const { state } = useDemo();
  const attention = state.accounting.issues.length;
  return (
    <div className="stack">
      <PageHeader title="Settings" sub="Owner-only. Changes apply immediately in this demo." />
      <Tabs
        tabs={[
          { to: "/settings", end: true, label: "Business" },
          { to: "/settings/catalog", label: "Services & materials" },
          { to: "/settings/schedule", label: "Schedule & closed dates" },
          { to: "/settings/reminders", label: "Reminders" },
          { to: "/settings/payments", label: "Payments & tax" },
          { to: "/settings/agreements", label: "Agreements" },
          { to: "/settings/integrations", label: "Integrations", badge: attention || undefined },
        ]}
      />
      {tab === "business" && <Business />}
      {tab === "catalog" && <Catalog />}
      {tab === "schedule" && <ScheduleSettings />}
      {tab === "reminders" && <Reminders />}
      {tab === "payments" && <Payments />}
      {tab === "agreements" && <Agreements />}
      {tab === "integrations" && <IntegrationsSettings />}
    </div>
  );
}

function useSave() {
  const { run } = useDemo();
  return (patch: { [K in keyof S]?: Partial<S[K]> }) => run(A.updateSettings, { patch }, { success: "Saved" });
}

function Business() {
  const { state } = useDemo();
  const save = useSave();
  const [b, setB] = useState(state.settings.business);
  return (
    <Panel title="Business details" sub="Printed on invoices and used as the sender name. Initially taken from hoffmanhvacllc.com." footer={<Button variant="primary" onClick={() => save({ business: b })}>Save</Button>}>
      <div className="stack">
        <div className="form-grid">
          <Field label="Business name">{(id) => <input id={id} className="input" value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} />}</Field>
          <Field label="Tagline">{(id) => <input id={id} className="input" value={b.tagline} onChange={(e) => setB({ ...b, tagline: e.target.value })} />}</Field>
          <Field label="Phone">{(id) => <input id={id} className="input" value={b.phone} onChange={(e) => setB({ ...b, phone: e.target.value })} />}</Field>
          <Field label="Email">{(id) => <input id={id} className="input" value={b.email} onChange={(e) => setB({ ...b, email: e.target.value })} />}</Field>
          <Field label="Website">{(id) => <input id={id} className="input" value={b.website} onChange={(e) => setB({ ...b, website: e.target.value })} />}</Field>
        </div>
        <AddressFields value={b.address} onChange={(address) => setB({ ...b, address })} />
        <div className="row"><img src="/brand/hoffman-logo.png" alt="Hoffman HVAC logo" style={{ height: 48 }} /><span className="muted small">Logo from hoffmanhvacllc.com</span></div>
      </div>
    </Panel>
  );
}

function Catalog() {
  const { state, run } = useDemo();
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const [draft, setDraft] = useState<Omit<CatalogItem, "id" | "archived">>({ name: "", description: "", unit: "each", priceCents: 0, kind: "material", taxable: true });
  const [price, setPrice] = useState("");
  const items = state.catalog.filter((c) => showArchived || !c.archived);
  return (
    <div className="stack">
      <Panel title="Services & materials" sub="Demo prices — Jacob sets real prices. Changing or removing an item never changes quotes or invoices already created." actions={<label className="check-inline small"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>} flush>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Item</th><th>Type</th><th>Unit</th><th className="r">Price</th><th>Taxable</th><th /></tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id} style={c.archived ? { opacity: 0.55 } : undefined}>
                  <td><input className="input input-sm" defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && run(A.updateCatalogItem, { itemId: c.id, patch: { name: e.target.value } })} aria-label="Name" />{c.archived && <Chip>Archived</Chip>}</td>
                  <td>{c.kind}</td>
                  <td>{c.unit}</td>
                  <td className="r" style={{ width: 130 }}><div className="money-input"><input className="input input-sm num" defaultValue={centsToInput(c.priceCents)} onBlur={(e) => { const v = parseMoney(e.target.value); if (v !== null && v !== c.priceCents) run(A.updateCatalogItem, { itemId: c.id, patch: { priceCents: v } }, { success: `${c.name}: ${fmtMoney(v)}`, sub: "Existing documents keep their original price." }); }} aria-label="Price" /></div></td>
                  <td><input type="checkbox" checked={c.taxable} onChange={(e) => run(A.updateCatalogItem, { itemId: c.id, patch: { taxable: e.target.checked } })} aria-label="Taxable" style={{ width: 18, height: 18 }} /></td>
                  <td>
                    {c.archived ? (
                      <Button size="sm" variant="ghost" icon={faRotateLeft} onClick={() => run(A.updateCatalogItem, { itemId: c.id, patch: { archived: false } })}>Restore</Button>
                    ) : (
                      <Button size="sm" variant="ghost" icon={A.catalogItemInUse(state, c.id) ? faBoxArchive : faTrash} onClick={async () => { const r = await run(A.removeCatalogItem, { itemId: c.id }); if (r) toast(r.archived ? "Archived — it's on past jobs or documents, which keep their copy" : "Removed"); }}>{A.catalogItemInUse(state, c.id) ? "Archive" : "Remove"}</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Add an item" footer={<Button variant="primary" icon={faPlus} disabled={!draft.name.trim()} onClick={async () => { const c = parseMoney(price); if (c === null) return; if (await run(A.addCatalogItem, { ...draft, priceCents: c }, { success: "Item added" })) { setDraft({ ...draft, name: "", description: "" }); setPrice(""); } }}>Add item</Button>}>
        <div className="form-grid">
          <Field label="Name">{(id) => <input id={id} className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field>
          <Field label="Type">{(id) => <select id={id} className="select" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as CatalogItem["kind"], taxable: e.target.value === "material" })}><option value="material">Material</option><option value="service">Service</option></select>}</Field>
          <Field label="Unit">{(id) => <input id={id} className="input" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} placeholder="each, ft, lb, hour" />}</Field>
          <Field label="Selling price">{(id) => <MoneyInput id={id} value={price} onChange={setPrice} />}</Field>
          <Field label="Description" className="span-2">{(id) => <input id={id} className="input" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />}</Field>
        </div>
      </Panel>
    </div>
  );
}

function ScheduleSettings() {
  const { state, run, today } = useDemo();
  const toast = useToast();
  const save = useSave();
  const s = state.settings.schedule;
  const [date, setDate] = useState("");
  const [label, setLabel] = useState("");
  return (
    <div className="stack">
      <Panel title="Working hours" sub="America/New_York">
        <div className="form-grid">
          <Field label="Automatic booking starts">{(id) => <input id={id} type="time" className="input" value={s.autoStart} onChange={(e) => save({ schedule: { autoStart: e.target.value } })} />}</Field>
          <Field label="Automatic visits must finish by">{(id) => <input id={id} type="time" className="input" value={s.autoEnd} onChange={(e) => save({ schedule: { autoEnd: e.target.value } })} />}</Field>
          <Field label="Extended hours (owner exceptions) until">{(id) => <input id={id} type="time" className="input" value={s.extendedEnd} onChange={(e) => save({ schedule: { extendedEnd: e.target.value } })} />}</Field>
          <Field label="Gap between appointments (minutes)">{(id) => <input id={id} type="number" min={0} step={15} className="input" value={s.gapMin} onChange={(e) => save({ schedule: { gapMin: Number(e.target.value) } })} />}</Field>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>Maintenance reserves {s.minutesPerSystem} minutes per system. Weekends are skipped. The gap also applies around blocked time (proposed).</p>
      </Panel>
      <Panel title="Closed dates" sub={<span className="row wrap">Sample closures are labeled — Hoffman's holiday policy hasn't been supplied. <Review /></span>} flush>
        <ul className="list">
          {state.closedDates.filter((c) => c.date >= today).map((c) => (
            <li key={c.id} className="list-item">
              <div className="grow">
                <div className="list-title">{fmtDate(c.date, { weekday: true, year: true })}</div>
                <div className="list-sub">{c.label}</div>
              </div>
              {c.sample && <Chip>Sample setting</Chip>}
              <Button size="sm" variant="ghost" icon={faTrash} aria-label="Remove closed date" onClick={() => run(A.removeClosedDate, { id: c.id }, { success: "Closed date removed" })} />
            </li>
          ))}
        </ul>
        <div className="panel-body row wrap">
          <input type="date" className="input" style={{ maxWidth: 180 }} value={date} min={today} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
          <input className="input" style={{ maxWidth: 260 }} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. Thanksgiving" aria-label="Label" />
          <Button icon={faPlus} disabled={!date} onClick={async () => { const r = await run(A.addClosedDate, { date, label }); if (r) { setDate(""); setLabel(""); toast("Closed date added", { sub: r.affectedVisitIds.length ? `${r.affectedVisitIds.length} appointment(s) on that date now show as conflicts — nothing was moved automatically.` : undefined }); } }}>Add closed date</Button>
        </div>
      </Panel>
    </div>
  );
}

function Reminders() {
  const { state } = useDemo();
  const save = useSave();
  const r = state.settings.reminders;
  return (
    <Panel title="Reminders" sub="Delivered by email and text. In this demo nothing is sent; see the Notification log.">
      <div className="stack">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Event</th><th>Timing</th><th>Recipients</th></tr></thead>
            <tbody>
              <tr><td>Customer appointment (any type)</td><td>{r.appointmentHoursBefore} hours before</td><td>Jacob and customer</td></tr>
              <tr><td>Repair/service call or installation</td><td>Additional {r.serviceExtraHoursBefore} hour before</td><td>Jacob and customer</td></tr>
              <tr><td>Agreement renewal</td><td>{state.settings.agreements.renewalReminderDays} days before expiration</td><td>Customer and Jacob <Review /></td></tr>
              <tr><td>Quote expiration</td><td>{state.settings.quotes.expiryReminderDays} days before</td><td>Jacob and customer</td></tr>
              <tr><td>Daily agenda</td><td>Each workday at <input type="time" className="input input-sm" style={{ width: 120, display: "inline-block" }} value={r.agendaTime} onChange={(e) => save({ reminders: { agendaTime: e.target.value } })} aria-label="Agenda time" /> <Review /></td><td>Jacob</td></tr>
              <tr><td>New portal message</td><td>When sent</td><td>The other side only</td></tr>
            </tbody>
          </table>
        </div>
        <div className="row-between check" style={{ cursor: "default" }}>
          <div>
            <div className="strong">Short-notice bookings get a confirmation</div>
            <div className="muted small">Booked less than 24 hours ahead → confirmation instead of a late 24-hour reminder. <Review /></div>
          </div>
          <Switch checked={r.confirmWhenUnder24h} onChange={(v) => save({ reminders: { confirmWhenUnder24h: v } })} label="Confirmation for short-notice bookings" />
        </div>
        <div className="row-between check" style={{ cursor: "default" }}>
          <div><div className="strong">Jacob by email</div></div>
          <Switch checked={r.jacobChannels.email} onChange={(v) => save({ reminders: { jacobChannels: { ...r.jacobChannels, email: v } } })} label="Jacob email" />
        </div>
        <div className="row-between check" style={{ cursor: "default" }}>
          <div><div className="strong">Jacob by text</div></div>
          <Switch checked={r.jacobChannels.sms} onChange={(v) => save({ reminders: { jacobChannels: { ...r.jacobChannels, sms: v } } })} label="Jacob text" />
        </div>
        <p className="muted small">Customer channels are set on each customer record. Reminder wording is a draft for review. <Review /></p>
      </div>
    </Panel>
  );
}

function Payments() {
  const { state } = useDemo();
  const { stripeMode } = useIntegrations();
  const save = useSave();
  const p = state.settings.payments;
  const t = state.settings.tax;
  const [handle, setHandle] = useState(p.venmo.handle);
  const [instr, setInstr] = useState(p.venmo.instructions);
  return (
    <div className="stack">
      <Panel title="Online card payments" sub={<span className="row wrap">Stripe · {stripeMode === "simulated" ? "simulated (no Stripe key connected)" : stripeMode === "test" ? "connected in test mode" : "connected · LIVE"}</span>}>
        <p className="small">Customers pay on Stripe's secure checkout page (cards, Apple Pay, Google Pay{p.cashAppPay ? ", Cash App Pay" : ""}). This app never collects or stores card numbers. Balances change only when Stripe confirms the payment, and each payment keeps Stripe's transaction ID. Connection, Cash App Pay and QuickBooks are under <Link className="link" to="/settings/integrations">Integrations</Link>.</p>
      </Panel>
      <Panel title="Venmo" sub={<span className="row wrap">Separate option with manual confirmation <Review /></span>} footer={<Button variant="primary" onClick={() => save({ payments: { venmo: { enabled: p.venmo.enabled, handle, instructions: instr } } })}>Save</Button>}>
        <div className="stack">
          <div className="row-between"><span className="strong">Show Venmo in the customer portal</span><Switch checked={p.venmo.enabled} onChange={(v) => save({ payments: { venmo: { ...p.venmo, enabled: v } } })} label="Venmo enabled" /></div>
          <Field label="Business Venmo handle" hint="Demo placeholder — enter Hoffman's real handle before production.">{(id) => <input id={id} className="input" value={handle} onChange={(e) => setHandle(e.target.value)} />}</Field>
          <Field label="Instructions shown to customers">{(id) => <textarea id={id} className="textarea" value={instr} onChange={(e) => setInstr(e.target.value)} />}</Field>
        </div>
      </Panel>
      <Panel title="Tax" sub={<span className="row wrap">Tax treatment hasn't been specified <Review /></span>}>
        <div className="stack">
          <div className="row-between"><span className="strong">Apply tax to taxable lines</span><Switch checked={t.enabled} onChange={(v) => save({ tax: { enabled: v } })} label="Tax enabled" /></div>
          <Field label="Demo rate (%)" hint="Placeholder only — not a legally correct rate. New quotes/invoices snapshot the rate; existing ones keep theirs.">{(id) => <input id={id} type="number" min={0} max={30} step={0.25} className="input" style={{ maxWidth: 140 }} value={t.ratePct} onChange={(e) => save({ tax: { ratePct: Number(e.target.value) } })} />}</Field>
        </div>
      </Panel>
      <Panel title="Invoices" sub={<span className="row wrap">Due on receipt <Review /></span>}>
        <Field label="Show unpaid invoices as Overdue after (days)" hint="Proposed default. The due date stays the issue date.">{(id) => <input id={id} type="number" min={0} className="input" style={{ maxWidth: 140 }} value={state.settings.invoices.overdueAfterDays} onChange={(e) => save({ invoices: { overdueAfterDays: Number(e.target.value) } })} />}</Field>
      </Panel>
    </div>
  );
}

function Agreements() {
  const { state } = useDemo();
  const save = useSave();
  const a = state.settings.agreements;
  const [price, setPrice] = useState(centsToInput(a.pricePerSystemCents));
  return (
    <div className="stack">
      <Panel title="Annual maintenance agreement" footer={<Button variant="primary" onClick={() => { const c = parseMoney(price); if (c) save({ agreements: { pricePerSystemCents: c } }); }}>Save price</Button>}>
        <div className="stack">
          <Field label="Price per system per year" hint="Applies to new agreements and renewals. Existing terms keep their price.">{(id) => <div style={{ maxWidth: 180 }}><MoneyInput id={id} value={price} onChange={setPrice} /></div>}</Field>
          <p className="small">Two visits per term at {a.visitMonths.join(" and ")} calendar months after the anchor date. Only confirmed full payment activates a term.</p>
        </div>
      </Panel>
      <Panel title="Renewal anchor rule" sub={<span className="row wrap">Not yet decided — isolated and configurable <Review /></span>}>
        <div className="stack-sm">
          {(Object.keys(RENEWAL_RULE_LABEL) as RenewalAnchorRule[]).map((k) => (
            <label key={k} className="check">
              <input type="radio" name="rule" checked={a.renewalAnchorRule === k} onChange={() => save({ agreements: { renewalAnchorRule: k } })} />
              <div>{RENEWAL_RULE_LABEL[k]}</div>
            </label>
          ))}
          <p className="muted small">Renewals are never charged automatically. Next-term visits are created only after the renewal is paid.</p>
        </div>
      </Panel>
    </div>
  );
}
