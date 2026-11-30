// Forms for customers, properties, equipment and maintenance agreements.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { faHandshake } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { Address, Customer, HvacSystem, ID, Property, SystemType } from "../domain/types";
import { agreementPrice } from "../domain/agreements";
import { maintenanceMinutes } from "../domain/scheduling";
import { fmtMoney } from "../domain/money";
import { fmtDuration } from "../domain/time";
import { Button, Callout, Field, Modal, PrivateTag } from "../ui/components";

export const SYSTEM_TYPES: SystemType[] = ["Heat pump", "Air conditioner", "Gas furnace", "Air handler", "Ductless mini split", "Package unit", "Rooftop unit", "Other"];
export const emptyAddress = (): Address => ({ line1: "", city: "", state: "SC", zip: "" });

export function AddressFields({ value, onChange, prefix = "" }: { value: Address; onChange: (a: Address) => void; prefix?: string }) {
  const set = (k: keyof Address) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="form-grid">
      <Field label={`${prefix}Street`} className="span-2">{(id) => <input id={id} className="input" value={value.line1} onChange={set("line1")} autoComplete="street-address" />}</Field>
      <Field label="City">{(id) => <input id={id} className="input" value={value.city} onChange={set("city")} />}</Field>
      <div className="form-grid" style={{ gap: 10 }}>
        <Field label="State">{(id) => <input id={id} className="input" value={value.state} maxLength={2} onChange={set("state")} />}</Field>
        <Field label="ZIP">{(id) => <input id={id} className="input" inputMode="numeric" value={value.zip} onChange={set("zip")} />}</Field>
      </div>
    </div>
  );
}

export type PropertyDraft = A.PropertyInput & { key: string; sameAsBilling?: boolean };

export function PropertyFields({ value, onChange, billing }: { value: PropertyDraft; onChange: (p: PropertyDraft) => void; billing?: Address }) {
  const team = value.team ?? {};
  return (
    <div className="stack-sm">
      <Field label="Property name" hint="e.g. Home, Rental on Elm St, Office">{(id) => <input id={id} className="input" value={value.label} onChange={(e) => onChange({ ...value, label: e.target.value })} />}</Field>
      {billing && (
        <label className="check-inline">
          <input type="checkbox" checked={!!value.sameAsBilling} onChange={(e) => onChange({ ...value, sameAsBilling: e.target.checked, address: e.target.checked ? billing : value.address })} /> Same as billing address
        </label>
      )}
      {!value.sameAsBilling && <AddressFields value={value.address} onChange={(address) => onChange({ ...value, address })} prefix="Service " />}
      <div className="form-grid">
        <Field label="Site contact">{(id) => <input id={id} className="input" value={value.siteContact.name} onChange={(e) => onChange({ ...value, siteContact: { ...value.siteContact, name: e.target.value } })} placeholder="Who lets you in" />}</Field>
        <Field label="Site phone">{(id) => <input id={id} className="input" inputMode="tel" value={value.siteContact.phone} onChange={(e) => onChange({ ...value, siteContact: { ...value.siteContact, phone: e.target.value } })} />}</Field>
      </div>
      <div className="team-notes stack-sm">
        <PrivateTag>Team-only access notes — never on invoices, PDFs or the portal</PrivateTag>
        <div className="form-grid">
          <Field label="Gate / door code">{(id) => <input id={id} className="input" value={team.gateCode ?? ""} onChange={(e) => onChange({ ...value, team: { ...team, gateCode: e.target.value } })} />}</Field>
          <Field label="Pets">{(id) => <input id={id} className="input" value={team.pets ?? ""} onChange={(e) => onChange({ ...value, team: { ...team, pets: e.target.value } })} />}</Field>
          <Field label="Access instructions" className="span-2">{(id) => <input id={id} className="input" value={team.access ?? ""} onChange={(e) => onChange({ ...value, team: { ...team, access: e.target.value } })} />}</Field>
          <Field label="Other notes" className="span-2">{(id) => <input id={id} className="input" value={team.notes ?? ""} onChange={(e) => onChange({ ...value, team: { ...team, notes: e.target.value } })} />}</Field>
        </div>
      </div>
    </div>
  );
}

export const emptySystem = (): A.SystemInput => ({ name: "", type: "Heat pump", brand: "", model: "", serial: "" });

export function SystemFields({ value, onChange }: { value: A.SystemInput; onChange: (s: A.SystemInput) => void }) {
  const set = (k: keyof A.SystemInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="form-grid">
      <Field label="Name">{(id) => <input id={id} className="input" value={value.name} onChange={set("name")} placeholder="e.g. Upstairs heat pump" />}</Field>
      <Field label="System type">{(id) => <select id={id} className="select" value={value.type} onChange={set("type")}>{SYSTEM_TYPES.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
      <Field label="Brand">{(id) => <input id={id} className="input" value={value.brand} onChange={set("brand")} />}</Field>
      <Field label="Model">{(id) => <input id={id} className="input" value={value.model} onChange={set("model")} />}</Field>
      <Field label="Serial number">{(id) => <input id={id} className="input" value={value.serial} onChange={set("serial")} />}</Field>
      <Field label="Installed">{(id) => <input id={id} type="date" className="input" value={value.installDate ?? ""} onChange={set("installDate")} />}</Field>
      <Field label="Warranty start (if known)">{(id) => <input id={id} type="date" className="input" value={value.warrantyStart ?? ""} onChange={set("warrantyStart")} />}</Field>
      <Field label="Warranty end (if known)" hint="Only enter dates you've confirmed — the app never assumes a warranty length.">{(id) => <input id={id} type="date" className="input" value={value.warrantyEnd ?? ""} onChange={set("warrantyEnd")} />}</Field>
      <Field label="Warranty notes" className="span-2">{(id) => <textarea id={id} className="textarea" value={value.warrantyNotes ?? ""} onChange={set("warrantyNotes")} placeholder="Registration status, coverage details, claim numbers" />}</Field>
    </div>
  );
}

export function SystemModal({ open, onClose, propertyId, system }: { open: boolean; onClose: () => void; propertyId: ID; system?: HvacSystem }) {
  const { run } = useDemo();
  const [v, setV] = useState<A.SystemInput>(emptySystem());
  useEffect(() => {
    if (open) setV(system ? { name: system.name, type: system.type, brand: system.brand, model: system.model, serial: system.serial, installDate: system.installDate, warrantyStart: system.warrantyStart, warrantyEnd: system.warrantyEnd, warrantyNotes: system.warrantyNotes } : emptySystem());
  }, [open, system]);
  const save = async () => {
    const ok = system ? await run(A.updateSystem, { systemId: system.id, patch: v }, { success: "Equipment updated" }) : await run(A.addSystem, { propertyId, system: v }, { success: "Equipment added" });
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title={system ? `Edit ${system.name}` : "Add equipment"} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!v.name.trim()}>Save</Button></>}>
      <SystemFields value={v} onChange={setV} />
    </Modal>
  );
}

export function PropertyModal({ open, onClose, customerId, property }: { open: boolean; onClose: () => void; customerId: ID; property?: Property }) {
  const { run } = useDemo();
  const blank = (): PropertyDraft => ({ key: "p", label: "", address: emptyAddress(), siteContact: { name: "", phone: "" }, team: {} });
  const [v, setV] = useState<PropertyDraft>(blank());
  useEffect(() => {
    if (open) setV(property ? { key: property.id, label: property.label, address: property.address, siteContact: property.siteContact, team: property.team } : blank());
  }, [open, property]);
  const save = async () => {
    const ok = property
      ? await run(A.updateProperty, { propertyId: property.id, patch: { label: v.label, address: v.address, siteContact: v.siteContact, team: v.team } }, { success: "Property updated", sub: "Jobs and invoices that reference it show the new details." })
      : await run(A.addProperty, { customerId, property: v }, { success: "Property added" });
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title={property ? `Edit ${property.label}` : "Add a property"} sub={property ? undefined : "Another service address for the same customer."} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <PropertyFields value={v} onChange={setV} />
    </Modal>
  );
}

export function BillingModal({ open, onClose, customer }: { open: boolean; onClose: () => void; customer: Customer }) {
  const { run } = useDemo();
  const [v, setV] = useState(customer);
  useEffect(() => {
    if (open) setV(customer);
  }, [open, customer]);
  const save = async () => {
    if (await run(A.updateCustomer, { customerId: customer.id, patch: { name: v.name, kind: v.kind, billing: v.billing, notify: v.notify, teamNote: v.teamNote } }, { success: "Customer updated", sub: "Shared details updated everywhere — nothing was re-created." })) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title="Customer & billing contact" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <div className="stack">
        <div className="form-grid">
          <Field label="Customer name">{(id) => <input id={id} className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
          <Field label="Type">{(id) => <select id={id} className="select" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as Customer["kind"] })}><option value="residential">Residential</option><option value="commercial">Commercial</option></select>}</Field>
          <Field label="Billing contact">{(id) => <input id={id} className="input" value={v.billing.contactName} onChange={(e) => setV({ ...v, billing: { ...v.billing, contactName: e.target.value } })} />}</Field>
          <Field label="Phone">{(id) => <input id={id} className="input" value={v.billing.phone} onChange={(e) => setV({ ...v, billing: { ...v.billing, phone: e.target.value } })} />}</Field>
          <Field label="Email" className="span-2">{(id) => <input id={id} type="email" className="input" value={v.billing.email} onChange={(e) => setV({ ...v, billing: { ...v.billing, email: e.target.value } })} />}</Field>
        </div>
        <AddressFields value={v.billing.address} onChange={(address) => setV({ ...v, billing: { ...v.billing, address } })} prefix="Billing " />
        <div className="row wrap">
          <label className="check-inline"><input type="checkbox" checked={v.notify.email} onChange={(e) => setV({ ...v, notify: { ...v.notify, email: e.target.checked } })} /> Email notifications</label>
          <label className="check-inline"><input type="checkbox" checked={v.notify.sms} onChange={(e) => setV({ ...v, notify: { ...v.notify, sms: e.target.checked } })} /> Text notifications</label>
        </div>
        <Field label={<>Team note about this customer <PrivateTag /></>}>{(id) => <textarea id={id} className="textarea" value={v.teamNote ?? ""} onChange={(e) => setV({ ...v, teamNote: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}

export function AgreementModal({ open, onClose, customerId, propertyId }: { open: boolean; onClose: () => void; customerId: ID; propertyId: ID }) {
  const { state, run } = useDemo();
  const navigate = useNavigate();
  const systems = state.systems.filter((s) => s.propertyId === propertyId && !s.retired);
  const covered = new Set(state.agreements.filter((a) => !a.canceledAt && a.propertyId === propertyId).flatMap((a) => a.systemIds));
  const [ids, setIds] = useState<ID[]>([]);
  useEffect(() => {
    if (open) setIds(systems.filter((s) => !covered.has(s.id)).map((s) => s.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, propertyId]);
  const per = state.settings.agreements.pricePerSystemCents;
  const price = agreementPrice(ids.length, per);
  const visitLen = maintenanceMinutes(ids.length, state.settings.schedule.minutesPerSystem);
  const create = async () => {
    const r = await run(A.createAgreement, { customerId, propertyId, systemIds: ids }, { success: "Agreement created — awaiting payment" });
    if (r) {
      onClose();
      navigate(`/agreements/${r.agreementId}`);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New maintenance agreement"
      sub={`${fmtMoney(per)} per system per year · paid upfront · two visits`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={faHandshake} disabled={ids.length === 0} onClick={create}>Create agreement</Button></>}
    >
      <div className="stack">
        <Field label="Systems covered">
          <div className="stack-sm">
            {systems.map((s) => (
              <label key={s.id} className="check" style={covered.has(s.id) ? { opacity: 0.55 } : undefined}>
                <input type="checkbox" disabled={covered.has(s.id)} checked={ids.includes(s.id)} onChange={(e) => setIds((x) => (e.target.checked ? [...x, s.id] : x.filter((i) => i !== s.id)))} />
                <div>
                  <div className="strong">{s.name}</div>
                  <div className="muted small">{s.brand} {s.model}{covered.has(s.id) ? " · already covered by an agreement" : ""}</div>
                </div>
              </label>
            ))}
            {systems.length === 0 && <p className="muted">Add equipment to this property first.</p>}
          </div>
        </Field>
        <Callout tone="ok" title={`${ids.length} system${ids.length === 1 ? "" : "s"} × ${fmtMoney(per)} = ${fmtMoney(price)} per year`}>
          Includes two maintenance visits ({fmtDuration(visitLen)} each). After full payment is confirmed, visits are created automatically for 6 and 12 calendar months after the payment date.
        </Callout>
        <p className="muted small">Next you'll send a payment request or record a payment. A sent invoice, partial or pending payment does not activate the agreement.</p>
      </div>
    </Modal>
  );
}
