// Workday clock for field workers (Jacob, Jordan). No break button. Running time comes from the
// saved start timestamp, so refreshing never resets it.

import { useState } from "react";
import { faRightToBracket, faRightFromBracket, faLocationDot, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import { openShiftFor, openJobEntryFor, isLikelyForgotten, weekTotals, workedMs, dayRangeMs } from "../domain/timeclock";
import { freshness } from "../domain/location";
import { fmtAgo, fmtHours, fmtInstant, localToInstant, toLocal } from "../domain/time";
import { Button, Chip, Field, Icon, Modal } from "../ui/components";

const fmtClock = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

export function ClockCard() {
  const { state, now, today, me, run } = useDemo();
  const [fixOpen, setFixOpen] = useState(false);
  const [endLocal, setEndLocal] = useState("");
  if (!me?.fieldWorker) return null;
  const shift = openShiftFor(state.shifts, me.id);
  const forgotten = shift && isLikelyForgotten(shift, now);
  const running = openJobEntryFor(state.jobTime, me.id);
  const runningJob = running && byId(state.jobs, running.jobId);
  const loc = state.locations.find((l) => l.userId === me.id);
  const f = freshness(loc?.last, now);
  const [from, to] = dayRangeMs(today);
  const todayMs = workedMs(state.shifts, me.id, from, to, now);
  const week = weekTotals(state.shifts, state.jobTime, me.id, today, now);

  return (
    <section className="hero-card" aria-label="Workday clock">
      {forgotten ? (
        <div className="stack-sm">
          <div className="row wrap">
            <Chip tone="warn">
              <Icon icon={faTriangleExclamation} /> Still clocked in from {fmtInstant(shift!.startAt, { weekday: true })}
            </Chip>
          </div>
          <h2>Did you forget to clock out?</h2>
          <p className="muted">Enter when you actually stopped. An owner reviews it. You can clock in again after.</p>
          <div>
            <Button variant="primary" size="lg" onClick={() => { setEndLocal(toLocal(shift!.startAt).date + "T16:30"); setFixOpen(true); }}>Enter clock-out time</Button>
          </div>
        </div>
      ) : shift ? (
        <div className="stack-sm">
          <div className="row-between wrap">
            <div>
              <div className="micro" style={{ color: "var(--text-on-dark-2)" }}>Clocked in since {fmtInstant(shift.startAt)}</div>
              <div className="clock-big">{fmtClock(Date.parse(now) - Date.parse(shift.startAt))}</div>
            </div>
            <Button variant="default" size="lg" icon={faRightFromBracket} onClick={() => run(A.clockOut, {}, { success: "Clocked out", sub: "Location collection stopped." })}>Clock out</Button>
          </div>
          <div className="row wrap">
            <Chip tone={runningJob ? "ok" : undefined}>{runningJob ? `On job #${runningJob.number} · ${byId(state.customers, runningJob.customerId)?.name}` : "Not on a job (drive/shop time)"}</Chip>
            <Chip tone={f.state === "live" ? "ok" : f.state === "stale" ? "warn" : undefined}>
              <Icon icon={faLocationDot} /> {f.state === "live" ? `Location live · ${fmtAgo(loc!.last!.at, now)}` : f.state === "stale" ? `Location stale · last ${fmtAgo(loc!.last!.at, now)}` : loc?.unavailableSince ? "Location unavailable" : "Waiting for location (simulated)"}
            </Chip>
          </div>
          <p className="muted small">Today {fmtHours(todayMs)} · This week {fmtHours(week.workedMs)} ({fmtHours(week.jobMs)} on jobs)</p>
        </div>
      ) : (
        <div className="row-between wrap">
          <div>
            <h2>Good {Number(toLocal(now).time.slice(0, 2)) < 12 ? "morning" : "afternoon"}, {me.name}</h2>
            <p className="muted">Clocked out · this week {fmtHours(week.workedMs)}. Location is only collected while clocked in.</p>
          </div>
          <Button variant="primary" size="lg" icon={faRightToBracket} onClick={() => run(A.clockIn, {}, { success: "Clocked in", sub: "Time at a job address is linked to that job automatically (simulated GPS)." })}>Clock in</Button>
        </div>
      )}
      <Modal
        open={fixOpen}
        onClose={() => setFixOpen(false)}
        title="When did you stop working?"
        footer={
          <>
            <Button onClick={() => setFixOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!endLocal} onClick={async () => { if (await run(A.reportForgottenClockOut, { shiftId: shift!.id, endAt: localToInstant(endLocal) }, { success: "Clock-out saved for owner review" })) setFixOpen(false); }}>Save</Button>
          </>
        }
      >
        <Field label="Clock-out time" hint="Saved with your name and flagged for Destiny or Jacob to review.">
          {(id) => <input id={id} type="datetime-local" className="input" value={endLocal} onChange={(e) => setEndLocal(e.target.value)} />}
        </Field>
      </Modal>
    </section>
  );
}
