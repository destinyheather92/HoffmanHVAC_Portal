// Quick view of a visit from the schedule: reschedule, cancel, delay notice — without re-entering anything.

import { useEffect, useState } from "react";
import { faArrowRight, faCalendarCheck, faBan, faMessage } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import { can } from "../domain/permissions";
import { fmtDate, fmtInstant, fmtDuration } from "../domain/time";
import { Button, Callout, Field, KV, Modal, SimTag } from "../ui/components";
import { WhenPicker, whenBlocked } from "./WhenPicker";
import { AddressBlock, JobStatusChip, KindChip, PhoneLink, visitSummary } from "./common";

export function VisitDrawer({ visitId, onClose }: { visitId?: string; onClose: () => void }) {
  const { state, run, nowLocal, today, me } = useDemo();
  const visit = visitId ? byId(state.visits, visitId) : undefined;
  const job = visit && byId(state.jobs, visit.jobId);
  const [mode, setMode] = useState<"view" | "move" | "cancel" | "notice">("view");
  const [when, setWhen] = useState<A.When>({ mode: "auto", fromDate: today });
  const [text, setText] = useState("");
  useEffect(() => {
    setMode("view");
    setText("");
    setWhen({ mode: "auto", fromDate: today });
  }, [visitId, today]);
  if (!visit || !job) return <Modal open={false} onClose={onClose} title="" />;
  const customer = byId(state.customers, job.customerId)!;
  const property = byId(state.properties, job.propertyId)!;
  const owner = can(me, "manage-schedule");

  return (
    <Modal
      open={!!visitId}
      onClose={onClose}
      drawer
      title={`${customer.name}`}
      sub={<span className="row wrap"><KindChip kind={job.kind} /> <JobStatusChip state={state} job={job} today={today} /></span>}
      footer={
        mode === "view" ? (
          <Button variant="primary" iconRight={faArrowRight} to={`/jobs/${job.id}`}>Open job</Button>
        ) : mode === "move" ? (
          <>
            <Button onClick={() => setMode("view")}>Back</Button>
            <Button variant="primary" icon={faCalendarCheck} disabled={whenBlocked(state, when, visit.durationMin, visit.id, nowLocal)} onClick={async () => { const r = await run(A.scheduleVisit, { visitId: visit.id, when }, { success: "Visit updated", sub: "Pending reminders were updated to match." }); if (r) setMode("view"); }}>
              Save new time
            </Button>
          </>
        ) : mode === "cancel" ? (
          <>
            <Button onClick={() => setMode("view")}>Back</Button>
            <Button variant="danger" icon={faBan} disabled={!text.trim()} onClick={async () => { const r = await run(A.cancelVisit, { visitId: visit.id, reason: text }, { success: "Appointment canceled", sub: "Its pending reminders were canceled." }); if (r) onClose(); }}>Cancel appointment</Button>
          </>
        ) : (
          <>
            <Button onClick={() => setMode("view")}>Back</Button>
            <Button variant="primary" icon={faMessage} disabled={!text.trim()} onClick={async () => { const r = await run(A.sendDelayNotice, { visitId: visit.id, text }, { success: "Notice sent (simulated)", sub: "The appointment time itself is unchanged." }); if (r) setMode("view"); }}>Send notice</Button>
          </>
        )
      }
    >
      {mode === "view" && (
        <div className="stack">
          <div>
            <div className="strong">{job.title}</div>
            <p className="muted">{job.description}</p>
          </div>
          <KV
            items={[
              ["When", visitSummary(visit)],
              ...(visit.targetDate ? ([["Due (agreement)", fmtDate(visit.targetDate, { year: true, weekday: true })]] as [string, string][]) : []),
              ["Length", fmtDuration(visit.durationMin)],
              ["Property", <AddressBlock key="a" address={property.address} />],
              ["Contact", <PhoneLink key="p" phone={property.siteContact.phone} label={`${property.siteContact.name} · ${property.siteContact.phone}`} />],
            ]}
          />
          {visit.needsSchedulingReason && <Callout tone="warn" title="Needs scheduling">{visit.needsSchedulingReason}</Callout>}
          {visit.override && <Callout tone="bad" title="Booked as an owner exception">{visit.override.reasons.join(" ")}</Callout>}
          {visit.conflictNote && <Callout tone="warn" title="Scheduling note">{visit.conflictNote}</Callout>}
          {visit.notices.length > 0 && (
            <div>
              <div className="micro">Notices sent to customer</div>
              {visit.notices.map((n) => (
                <p key={n.at} className="small">{fmtInstant(n.at)} — {n.text}</p>
              ))}
            </div>
          )}
          {owner && visit.status !== "completed" && visit.status !== "canceled" && (
            <div className="row wrap">
              <Button icon={faCalendarCheck} onClick={() => { setWhen({ mode: "auto", fromDate: visit.targetDate && visit.targetDate > today ? visit.targetDate : today }); setMode("move"); }}>{visit.status === "scheduled" ? "Reschedule" : "Schedule"}</Button>
              {visit.status === "scheduled" && <Button icon={faMessage} onClick={() => { setText(`Running about 30 minutes behind — we'll still be there today. Your appointment time hasn't changed.`); setMode("notice"); }}>Delay / arrival notice</Button>}
              {!job.agreement && <Button variant="danger" icon={faBan} onClick={() => { setText(""); setMode("cancel"); }}>Cancel</Button>}
            </div>
          )}
          <div>
            <div className="micro">History</div>
            {visit.history.slice(-5).map((h, i) => (
              <p key={i} className="small muted">{fmtInstant(h.at)} — {h.text}</p>
            ))}
          </div>
        </div>
      )}
      {mode === "move" && (
        <div className="stack">
          <p className="muted">Customer, property and agreement details stay as they are. Reminders update automatically.</p>
          <WhenPicker state={state} value={when} onChange={setWhen} durationMin={visit.durationMin} excludeVisitId={visit.id} nowLocal={nowLocal} today={today} targetDate={visit.targetDate} allowUnscheduled />
        </div>
      )}
      {mode === "cancel" && (
        <Field label="Why is it canceled?">{(id) => <textarea id={id} className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Customer postponed until spring" autoFocus />}</Field>
      )}
      {mode === "notice" && (
        <div className="stack">
          <Field label="Message to the customer" hint="Communicates a delay or arrival window. The stored appointment time does not change.">{(id) => <textarea id={id} className="textarea" value={text} onChange={(e) => setText(e.target.value)} autoFocus />}</Field>
          <SimTag>Sent by email/text in production — simulated here</SimTag>
        </div>
      )}
    </Modal>
  );
}
