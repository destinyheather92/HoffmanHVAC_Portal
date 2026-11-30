// Demo tools: the simulation clock, reminders, simulated location and payment-provider events.
// None of this exists in the production app; it stands in for time passing, phones and providers.

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { faForward, faBell, faLocationDot, faCreditCard, faRotateLeft, faListCheck, faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import { DAY, HOUR, fmtAgo, fmtInstant, localToMs, toLocal } from "../domain/time";
import { freshness } from "../domain/location";
import { openShiftFor, openJobEntryFor } from "../domain/timeclock";
import { REMINDER_KIND_LABEL } from "../domain/reminders";
import { fmtMoney } from "../domain/money";
import { pendingReminders } from "../data/selectors";
import { Button, Modal, SimTag, Chip } from "../ui/components";
import { useToast } from "../ui/Toast";
import type { Session } from "../domain/types";

export default function DemoControls({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, now, run, reset } = useDemo();
  const toast = useToast();
  const navigate = useNavigate();
  const [confirmReset, setConfirmReset] = useState(false);
  const [jump, setJump] = useState("");
  const [worker, setWorker] = useState("u-jordan");
  const todays = A.todaysJobPlaces(state, now).map((p) => byId(state.jobs, p.jobId)!);
  const [arriveJob, setArriveJob] = useState("");

  const advance = async (ms: number) => {
    await run(A.advanceClock, { ms });
    const r = await run(A.runReminders, {}, { quiet: true });
    toast(`Demo clock moved forward`, { sub: r && r.sent ? `${r.sent} reminder${r.sent === 1 ? "" : "s"} became due and were sent (simulated).` : "No reminders were due." });
  };
  const jumpTo = async () => {
    if (!jump) return;
    const target = localToMs(jump.replace(" ", "T").slice(0, 16));
    const diff = target - Date.parse(now);
    if (diff <= 0) return toast("Pick a time after the current demo time.", { tone: "error" });
    await advance(diff);
  };
  const go = async (session: Session, path: string) => {
    await run(A.setSession, { session });
    onClose();
    navigate(path);
  };
  const w = byId(state.users, worker)!;
  const loc = state.locations.find((l) => l.userId === worker);
  const shift = openShiftFor(state.shifts, worker);
  const running = openJobEntryFor(state.jobTime, worker);
  const f = freshness(loc?.last, now);
  const sim = async (s: A.SimLocation) => {
    const r = await run(A.simulateLocation, { userId: worker, sim: s });
    if (r) toast(r.outcome);
  };
  const brookfield = todays.filter((j) => byId(state.properties, j.propertyId)?.address.line1.includes("Brookfield")).map((j) => j.id);
  const checkouts = [...state.checkouts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);
  const jacob = { kind: "staff", userId: "u-jacob" } as const;
  const jordan = { kind: "staff", userId: "u-jordan" } as const;
  const destiny = { kind: "staff", userId: "u-destiny" } as const;
  const cust = (name: string) => state.customers.find((c) => c.name.includes(name));

  return (
    <Modal open={open} onClose={onClose} drawer title="Demo controls" sub={<SimTag>Stand-ins for time, phones and providers</SimTag>}>
      <div className="stack">
        <section className="demo-section">
          <h3>
            <span className="micro">Simulation clock</span>
          </h3>
          <p className="strong">{fmtInstant(now, { weekday: true, year: true })} ET</p>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <Button size="sm" icon={faForward} onClick={() => advance(HOUR)}>+1 hour</Button>
            <Button size="sm" icon={faForward} onClick={() => advance(3 * HOUR)}>+3 hours</Button>
            <Button size="sm" icon={faForward} onClick={() => advance(DAY)}>+1 day</Button>
            <Button size="sm" icon={faForward} onClick={() => advance(7 * DAY)}>+1 week</Button>
            <Button size="sm" icon={faForward} onClick={() => advance(30 * DAY)}>+30 days</Button>
          </div>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <input type="datetime-local" className="input input-sm" style={{ maxWidth: 230 }} value={jump} min={toLocal(now).dateTime} onChange={(e) => setJump(e.target.value)} aria-label="Jump to date and time" />
            <Button size="sm" onClick={jumpTo} disabled={!jump}>Jump</Button>
            <Button size="sm" variant="dark" icon={faBell} onClick={async () => { const r = await run(A.runReminders, {}); toast(r?.sent ? `${r.sent} reminder${r.sent === 1 ? "" : "s"} sent (simulated)` : "No reminders due right now."); }}>Run due reminders</Button>
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>Time only moves forward here. Reminders run while this page is open — a browser demo can't send anything while it's closed. Production uses a server scheduler and real email/SMS providers.</p>
        </section>

        <section className="demo-section">
          <h3 className="row-between">
            <span className="micro">Upcoming reminders</span>
            <Button size="sm" variant="ghost" onClick={() => { onClose(); navigate("/notifications"); }} iconRight={faArrowRight}>Notification log</Button>
          </h3>
          <ul className="list mini-list">
            {pendingReminders(state, 6).map((r) => (
              <li key={r.id} className="mini-item">
                <div className="strong small">{REMINDER_KIND_LABEL[r.kind]}</div>
                <div className="muted small">{fmtInstant(r.dueAt, { weekday: true })} · to {r.recipients.map((x) => x.name).join(" & ")}</div>
                <div className="small">{r.subject}</div>
              </li>
            ))}
            {pendingReminders(state, 1).length === 0 && <li className="muted small">Nothing queued.</li>}
          </ul>
        </section>

        <section className="demo-section">
          <h3>
            <span className="micro">Simulated location</span>
          </h3>
          <div className="row wrap">
            <select className="select input-sm" style={{ maxWidth: 160 }} value={worker} onChange={(e) => setWorker(e.target.value)} aria-label="Worker">
              {state.users.filter((u) => u.fieldWorker).map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
            <span className="small">
              {shift ? <Chip tone="ok">Clocked in</Chip> : <Chip>Clocked out — location not collected</Chip>}{" "}
              {shift && (f.state === "live" ? <Chip tone="ok">Live · {fmtAgo(loc!.last!.at, now)}</Chip> : f.state === "stale" ? <Chip tone="warn">Stale · last seen {fmtAgo(loc!.last!.at, now)}</Chip> : <Chip>No location yet</Chip>)}
            </span>
          </div>
          {running && <p className="small" style={{ marginTop: 6 }}>Timing job #{byId(state.jobs, running.jobId)?.number} since {fmtInstant(running.startAt)}</p>}
          <div className="row wrap" style={{ marginTop: 8 }}>
            <select className="select input-sm" style={{ maxWidth: 260 }} value={arriveJob} onChange={(e) => setArriveJob(e.target.value)} aria-label="Arrive at job">
              <option value="">Arrive at one of today's jobs…</option>
              {todays.map((j) => (
                <option key={j.id} value={j.id}>
                  #{j.number} {byId(state.customers, j.customerId)?.name} — {byId(state.properties, j.propertyId)?.address.line1}
                </option>
              ))}
            </select>
            <Button size="sm" icon={faLocationDot} disabled={!arriveJob || !shift} onClick={() => sim({ mode: "arrive", jobId: arriveJob })}>Arrive</Button>
            <Button size="sm" disabled={!shift} onClick={() => sim({ mode: "leave" })}>Leave property</Button>
            <Button size="sm" disabled={!shift} onClick={() => sim({ mode: "unavailable" })}>GPS unavailable</Button>
            <Button size="sm" disabled={!shift || todays.length < 2} onClick={() => sim({ mode: "imprecise", jobIds: (brookfield.length >= 2 ? brookfield : todays.slice(0, 2).map((j) => j.id)) })}>Imprecise fix</Button>
          </div>
          {todays.length === 0 && (
            <div className="row wrap" style={{ marginTop: 8 }}>
              <span className="small">No crew jobs today.</span>
              <Button size="sm" variant="dark" icon={faForward} onClick={() => { const v = state.visits.filter((x) => x.status === "scheduled" && x.start && x.start > toLocal(now).dateTime).sort((a, b) => a.start!.localeCompare(b.start!))[0]; if (v) advance(localToMs(`${v.start!.slice(0, 10)}T08:45`) - Date.parse(now)); }}>Jump to next workday, 8:45 AM</Button>
            </div>
          )}
          <p className="muted small" style={{ marginTop: 8 }}>
            {w.name} must be clocked in for location to be collected. A basic browser demo can't promise continuous or locked-phone GPS; production needs a mobile/background-location build and a field trial.
          </p>
        </section>

        <section className="demo-section">
          <h3>
            <span className="micro">Payment provider events</span>
          </h3>
          {checkouts.length === 0 && <p className="muted small">No online checkouts yet. Pay an invoice or deposit from a customer portal.</p>}
          <ul className="list mini-list">
            {checkouts.map((c) => (
              <li key={c.id} className="mini-item">
                <div className="row-between">
                  <span className="small strong">{byId(state.customers, c.customerId)?.name} · {fmtMoney(c.amountCents)}</span>
                  <Chip tone={c.status === "succeeded" ? "ok" : c.status === "failed" ? "bad" : c.status === "pending" ? "warn" : undefined}>{c.status}</Chip>
                </div>
                {c.provider && <p className="muted small">Real Stripe checkout ({c.provider.livemode ? "live" : "test mode"}). Stripe decides the outcome; the app checks it every minute while open.</p>}
                <div className="row wrap" style={{ marginTop: 6 }}>
                  {!c.provider && (c.status === "pending" || c.status === "open") && (
                    <>
                      <Button size="sm" variant="ok" onClick={async () => { const r = await run(A.simulateCheckoutOutcome, { checkoutId: c.id, outcome: "success" }); if (r) toast(r.reason); }}>Provider confirms payment</Button>
                      <Button size="sm" onClick={async () => { const r = await run(A.simulateCheckoutOutcome, { checkoutId: c.id, outcome: "failure" }); if (r) toast(r.reason); }}>Provider reports failure</Button>
                    </>
                  )}
                  {!c.provider && c.events.length > 0 && (
                    <Button size="sm" variant="ghost" icon={faRotateLeft} onClick={async () => { const r = await run(A.replayPaymentEvent, { checkoutId: c.id }); if (r) toast(`Replayed event: ${r.reason}`); }}>Replay last event</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="demo-section">
          <h3>
            <span className="micro">Try the workflows</span>
          </h3>
          <ol className="guide-list">
            <li><button className="link" onClick={() => go(destiny, "/customers/new")}>Add a customer with two properties</button> (as Destiny)</li>
            <li><button className="link" onClick={() => go(jacob, `/customers/${cust("Ellison")?.id}`)}>Sell a 2-system agreement ($520)</button> on Ellison's rental, then record payment</li>
            <li><button className="link" onClick={() => go(jacob, "/schedule")}>See visits moved past weekends/closures</button> and the 8-hour no-slot case</li>
            <li><button className="link" onClick={() => go(jacob, `/customers/${cust("Porter")?.id}`)}>Renew the Porter agreement</button> (final visit after the anniversary)</li>
            <li><button className="link" onClick={() => go(jordan, "/")}>Work the Freeman repair as Jordan</button>, then approve onsite as Jacob and invoice</li>
            <li><button className="link" onClick={() => go({ kind: "customer", customerId: cust("Mendez")!.id }, `/portal/${cust("Mendez")!.portalToken}/billing`)}>Approve Gloria's quote in her portal</button>, then try to start before the deposit</li>
            <li><button className="link" onClick={() => go(destiny, "/billing/invoices")}>Record a check and cash</button> on Tom Bradley's invoice</li>
            <li><button className="link" onClick={() => go(jacob, "/billing")}>Share selected photos</button> on Priya's repair, then view her portal</li>
            <li><button className="link" onClick={() => go(jacob, "/messages")}>Reply to portal messages</button>, advance the clock, reschedule a visit</li>
            <li><button className="link" onClick={() => go(jordan, "/")}>Clock Jordan in</button> and simulate arrival/departure above</li>
            <li><button className="link" onClick={() => go(jordan, "/billing")}>Check what Jordan can't open</button> and compare a customer portal</li>
          </ol>
          <p className="muted small">Full walkthrough: WALKTHROUGH.md in the project folder.</p>
        </section>

        <section className="demo-section">
          <h3>
            <span className="micro">Demo data</span>
          </h3>
          <p className="small">Everything is saved in this browser only. A different browser or device starts its own separate demo. No real Jobber data is used and nothing is sent anywhere.</p>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <Button variant="danger" icon={faRotateLeft} onClick={() => setConfirmReset(true)}>Reset demo</Button>
            <Button variant="ghost" icon={faListCheck} onClick={() => { onClose(); navigate("/notifications"); }}>Notification log</Button>
            <Button variant="ghost" icon={faCreditCard} onClick={() => go(jacob, "/billing/payments")}>Payment ledger</Button>
          </div>
        </section>
      </div>
      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset the demo?"
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button variant="primary" icon={faRotateLeft} onClick={async () => { await reset(); setConfirmReset(false); onClose(); navigate("/"); toast("Demo reset to fresh sample data"); }}>Reset demo</Button>
          </>
        }
      >
        <p>All changes in this browser — customers, jobs, payments, photos, time and settings — are replaced with fresh fictional sample data. Nothing outside this browser is affected.</p>
      </Modal>
    </Modal>
  );
}
