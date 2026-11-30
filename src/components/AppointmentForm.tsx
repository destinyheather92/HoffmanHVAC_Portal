// New appointment: customer/property → what → how long → when. No worker assignment needed.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { faCalendarPlus } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { ID, JobKind } from "../domain/types";
import { maintenanceMinutes } from "../domain/scheduling";
import { fmtDuration, fmtDateTimeLocal } from "../domain/time";
import { JOB_KIND_LABEL } from "../domain/reminders";
import { Button, Field, Modal } from "../ui/components";
import { CustomerPicker } from "./CustomerPicker";
import { WhenPicker, whenBlocked } from "./WhenPicker";
import { addressLine } from "./common";

const DURATIONS = [60, 90, 120, 180, 240, 360];

export function AppointmentForm({ open, onClose, preset }: { open: boolean; onClose: () => void; preset?: { customerId?: ID; propertyId?: ID; kind?: JobKind } }) {
  const { state, run, nowLocal, today } = useDemo();
  const navigate = useNavigate();
  const [customerId, setCustomerId] = useState<ID | undefined>(preset?.customerId);
  const [propertyId, setPropertyId] = useState<ID | undefined>(preset?.propertyId);
  const [kind, setKind] = useState<JobKind>(preset?.kind ?? "repair");
  const [systemIds, setSystemIds] = useState<ID[]>([]);
  const [description, setDescription] = useState("");
  const [duration, setDuration] = useState(90);
  const [when, setWhen] = useState<A.When>({ mode: "auto", fromDate: today });

  useEffect(() => {
    if (open) {
      setCustomerId(preset?.customerId);
      setPropertyId(preset?.propertyId);
      setKind(preset?.kind ?? "repair");
      setSystemIds([]);
      setDescription("");
      setDuration(90);
      setWhen({ mode: "auto", fromDate: today });
    }
  }, [open, preset?.customerId, preset?.propertyId, preset?.kind, today]);

  const properties = customerId ? state.properties.filter((p) => p.customerId === customerId) : [];
  useEffect(() => {
    if (customerId && properties.length === 1) setPropertyId(properties[0].id);
    if (customerId && propertyId && !properties.some((p) => p.id === propertyId)) setPropertyId(undefined);
  }, [customerId, properties, propertyId]);
  const systems = propertyId ? state.systems.filter((s) => s.propertyId === propertyId && !s.retired) : [];
  useEffect(() => {
    if (kind === "maintenance") setSystemIds(systems.map((s) => s.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, kind]);

  const durationMin = kind === "maintenance" ? maintenanceMinutes(systemIds.length, state.settings.schedule.minutesPerSystem) : duration;
  const placeholder = kind === "maintenance" ? `Maintenance for ${systemIds.length} system${systemIds.length === 1 ? "" : "s"}` : kind === "installation" ? "What's being installed" : "What's wrong, in the customer's words";
  const ready = customerId && propertyId && (description.trim() || kind === "maintenance") && (kind !== "maintenance" || systemIds.length > 0) && !whenBlocked(state, when, durationMin, undefined, nowLocal);

  const submit = async () => {
    const r = await run(A.createAppointment, { customerId: customerId!, propertyId: propertyId!, kind, description: description.trim() || placeholder, systemIds, durationMin, when });
    if (!r) return;
    onClose();
    navigate(`/jobs/${r.jobId}`, { state: { toast: r.status === "scheduled" ? `Booked ${fmtDateTimeLocal(r.start)}` : "Added to Needs scheduling" } });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="New appointment"
      sub="Pick the customer and property once — address, contacts and equipment come from their record."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={faCalendarPlus} disabled={!ready} onClick={submit}>
            {when.mode === "unscheduled" ? "Add to Needs scheduling" : "Book appointment"}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Customer">
          <CustomerPicker state={state} value={customerId} onChange={setCustomerId} />
        </Field>
        {customerId && properties.length > 1 && (
          <Field label="Property">
            <div className="stack-sm">
              {properties.map((p) => (
                <label key={p.id} className="check">
                  <input type="radio" name="prop" checked={propertyId === p.id} onChange={() => setPropertyId(p.id)} />
                  <div>
                    <div className="strong">{p.label}</div>
                    <div className="muted small">{addressLine(p.address)}</div>
                  </div>
                </label>
              ))}
            </div>
          </Field>
        )}
        {propertyId && (
          <>
            <Field label="Type of work">
              <div className="choice-row">
                {(["maintenance", "repair", "installation"] as JobKind[]).map((k) => (
                  <button key={k} type="button" className="choice" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {JOB_KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            </Field>
            {systems.length > 0 && (
              <Field label={kind === "maintenance" ? "Systems to service (1 hour each, one visit)" : "Equipment involved (optional)"}>
                <div className="grid-2-even" style={{ gap: 8 }}>
                  {systems.map((s) => (
                    <label key={s.id} className="check">
                      <input type="checkbox" checked={systemIds.includes(s.id)} onChange={(e) => setSystemIds((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id)))} />
                      <div>
                        <div className="strong">{s.name}</div>
                        <div className="muted small">{s.brand} {s.model}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </Field>
            )}
            <Field label="What needs doing">{(id) => <textarea id={id} className="textarea" value={description} placeholder={placeholder} onChange={(e) => setDescription(e.target.value)} />}</Field>
            <Field label="How long" hint={kind === "maintenance" ? "Maintenance reserves one hour per system." : undefined}>
              {kind === "maintenance" ? (
                <div className="strong">{fmtDuration(durationMin)}</div>
              ) : (
                <div className="choice-row">
                  {DURATIONS.map((d) => (
                    <button key={d} type="button" className="choice" aria-pressed={duration === d} onClick={() => setDuration(d)}>
                      {fmtDuration(d)}
                    </button>
                  ))}
                  <input className="input" style={{ width: 110 }} type="number" min={15} step={15} value={duration} onChange={(e) => setDuration(Number(e.target.value))} aria-label="Minutes" />
                  <span className="muted small" style={{ alignSelf: "center" }}>min</span>
                </div>
              )}
            </Field>
            <Field label="When">
              <WhenPicker state={state} value={when} onChange={setWhen} durationMin={durationMin} nowLocal={nowLocal} today={today} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
