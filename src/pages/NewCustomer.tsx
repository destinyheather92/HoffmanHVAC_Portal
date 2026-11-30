import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { faPlus, faTrash, faUserPlus } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { Address, Customer } from "../domain/types";
import { AddressFields, PropertyFields, SystemFields, emptyAddress, emptySystem, type PropertyDraft } from "../components/CustomerForms";
import { Button, Field, PageHeader, Panel } from "../ui/components";

const key = () => Math.random().toString(36).slice(2);

export default function NewCustomer() {
  const { run } = useDemo();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Customer["kind"]>("residential");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [billing, setBilling] = useState<Address>(emptyAddress());
  const [notify, setNotify] = useState({ email: true, sms: true });
  const [props, setProps] = useState<(PropertyDraft & { systemsDraft: (A.SystemInput & { key: string })[] })[]>([
    { key: key(), label: "Home", address: emptyAddress(), sameAsBilling: true, siteContact: { name: "", phone: "" }, team: {}, systemsDraft: [] },
  ]);

  const save = async () => {
    const r = await run(A.createCustomer, {
      name,
      kind,
      billing: { contactName: contact || name, phone, email, address: billing },
      notify,
      properties: props.map((p) => ({
        label: p.label,
        address: p.sameAsBilling ? billing : p.address,
        siteContact: { name: p.siteContact.name || contact || name, phone: p.siteContact.phone || phone },
        team: p.team,
        systems: p.systemsDraft.filter((s) => s.name.trim()),
      })),
    }, { success: "Customer added", sub: "Properties and equipment are ready for scheduling and billing." });
    if (r) navigate(`/customers/${r.customerId}`);
  };

  const setProp = (k: string, patch: Partial<(typeof props)[number]>) => setProps((ps) => ps.map((p) => (p.key === k ? { ...p, ...patch } : p)));

  return (
    <div className="stack">
      <PageHeader back={{ to: "/customers", label: "Customers" }} title="New customer" sub="Enter it once. Scheduling, agreements and invoices reuse these details." actions={<Button variant="primary" icon={faUserPlus} onClick={save}>Save customer</Button>} />
      <Panel title="Customer & billing contact">
        <div className="stack">
          <div className="form-grid">
            <Field label="Customer name">{(id) => <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Person, couple or business" />}</Field>
            <Field label="Type">{(id) => <select id={id} className="select" value={kind} onChange={(e) => setKind(e.target.value as Customer["kind"])}><option value="residential">Residential</option><option value="commercial">Commercial</option></select>}</Field>
            <Field label="Billing contact (if different)">{(id) => <input id={id} className="input" value={contact} onChange={(e) => setContact(e.target.value)} />}</Field>
            <Field label="Phone">{(id) => <input id={id} className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
            <Field label="Email" className="span-2">{(id) => <input id={id} type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          </div>
          <AddressFields value={billing} onChange={setBilling} prefix="Billing " />
          <div className="row wrap">
            <label className="check-inline"><input type="checkbox" checked={notify.email} onChange={(e) => setNotify({ ...notify, email: e.target.checked })} /> Email notifications</label>
            <label className="check-inline"><input type="checkbox" checked={notify.sms} onChange={(e) => setNotify({ ...notify, sms: e.target.checked })} /> Text notifications</label>
          </div>
        </div>
      </Panel>

      {props.map((p, i) => (
        <Panel key={p.key} title={`Property ${i + 1}`} sub="Service address" actions={props.length > 1 && <Button size="sm" variant="ghost" icon={faTrash} onClick={() => setProps((ps) => ps.filter((x) => x.key !== p.key))}>Remove</Button>}>
          <div className="stack">
            <PropertyFields value={p} billing={billing} onChange={(np) => setProp(p.key, { ...np, address: np.sameAsBilling ? billing : np.address })} />
            <div>
              <div className="micro" style={{ marginBottom: 8 }}>Equipment at this property</div>
              <div className="stack">
                {p.systemsDraft.map((s) => (
                  <div key={s.key} className="panel" style={{ padding: 14 }}>
                    <SystemFields value={s} onChange={(ns) => setProp(p.key, { systemsDraft: p.systemsDraft.map((x) => (x.key === s.key ? { ...ns, key: s.key } : x)) })} />
                    <Button size="sm" variant="ghost" icon={faTrash} onClick={() => setProp(p.key, { systemsDraft: p.systemsDraft.filter((x) => x.key !== s.key) })}>Remove equipment</Button>
                  </div>
                ))}
                <div>
                  <Button size="sm" icon={faPlus} onClick={() => setProp(p.key, { systemsDraft: [...p.systemsDraft, { ...emptySystem(), key: key() }] })}>Add equipment</Button>
                </div>
              </div>
            </div>
          </div>
        </Panel>
      ))}
      <div className="row wrap">
        <Button icon={faPlus} onClick={() => setProps((ps) => [...ps, { key: key(), label: "", address: emptyAddress(), siteContact: { name: "", phone: "" }, team: {}, systemsDraft: [] }])}>Add another property</Button>
        <span className="grow" />
        <Button variant="primary" size="lg" icon={faUserPlus} onClick={save}>Save customer</Button>
      </div>
    </div>
  );
}
