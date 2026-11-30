import { useState } from "react";
import { faChevronLeft, faChevronRight, faPen, faCheck, faLocationDot } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { Shift } from "../domain/types";
import { can, jobTimeVisibleTo, shiftsVisibleTo } from "../domain/permissions";
import { weekTotals, openJobEntryFor, openShiftFor, isLikelyForgotten } from "../domain/timeclock";
import { freshness } from "../domain/location";
import { addDays, fmtAgo, fmtDate, fmtHours, fmtInstant, localToInstant, startOfWeek, toLocal, weekdayName } from "../domain/time";
import { ClockCard } from "../components/ClockCard";
import { Button, Callout, Chip, Field, Icon, Modal, PageHeader, Panel, Segmented } from "../ui/components";

export default function Time() {
  const { state, today, me } = useDemo();
  const owner = can(me, "view-all-time");
  const [week, setWeek] = useState(startOfWeek(today));
  const [view, setView] = useState<"team" | "mine">(owner ? "team" : "mine");
  if (!me) return null;
  const people = view === "team" && owner ? state.users.filter((u) => u.fieldWorker) : [me];

  return (
    <div className="stack">
      <PageHeader title="Time" sub={owner ? "Workday time (paid) and job time are tracked separately. Driving between jobs stays in the workday." : "Your workday and job time. Only you and the owners can see it."} />
      {me.fieldWorker && <ClockCard />}
      <div className="toolbar">
        {owner && me.fieldWorker && <Segmented label="Whose time" value={view} onChange={setView} options={[{ value: "team", label: "Crew" }, { value: "mine", label: "Mine" }]} />}
        <Button size="sm" icon={faChevronLeft} aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))} />
        <Button size="sm" onClick={() => setWeek(startOfWeek(today))}>This week</Button>
        <Button size="sm" icon={faChevronRight} aria-label="Next week" onClick={() => setWeek(addDays(week, 7))} />
        <strong>Week of {fmtDate(week, { year: true })}</strong>
      </div>
      {owner && view === "team" && <CrewLocations />}
      {people.map((u) => (
        <PersonWeek key={u.id} userId={u.id} week={week} />
      ))}
    </div>
  );
}

function CrewLocations() {
  const { state, now } = useDemo();
  return (
    <Panel title={<><Icon icon={faLocationDot} /> Crew locations</>} sub="Simulated. Collected only while clocked in. Older than 5 minutes = stale, never shown as live." flush>
      <ul className="list">
        {state.users.filter((u) => u.fieldWorker).map((u) => {
          const shift = openShiftFor(state.shifts, u.id);
          const loc = state.locations.find((l) => l.userId === u.id);
          const f = freshness(loc?.last, now);
          const running = openJobEntryFor(state.jobTime, u.id);
          const job = running && byId(state.jobs, running.jobId);
          return (
            <li key={u.id} className="list-item">
              <div className="grow">
                <div className="list-title">{u.name}</div>
                <div className="list-sub">
                  {!shift ? "Clocked out — no location collected" : job ? `At job #${job.number} · ${byId(state.customers, job.customerId)?.name} — ${byId(state.properties, job.propertyId)?.address.line1}` : loc?.pendingChoice ? `Needs to pick a job: ${loc.pendingChoice.reason}` : "Not at a job address"}
                </div>
              </div>
              {shift && (f.state === "live" ? <Chip tone="ok">Live · {fmtAgo(loc!.last!.at, now)}</Chip> : f.state === "stale" ? <Chip tone="warn">Stale · last seen {fmtAgo(loc!.last!.at, now)}</Chip> : <Chip>{loc?.unavailableSince ? "Unavailable" : "No fix yet"}</Chip>)}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function PersonWeek({ userId, week }: { userId: string; week: string }) {
  const { state, now, me, run } = useDemo();
  const [edit, setEdit] = useState<Shift | null>(null);
  const u = byId(state.users, userId)!;
  const owner = can(me, "edit-time");
  const shifts = shiftsVisibleTo(state, me!).filter((s) => s.userId === userId);
  const entries = jobTimeVisibleTo(state, me!).filter((e) => e.userId === userId);
  const totals = weekTotals(shifts, entries, userId, week, now);
  const weekEnd = addDays(week, 7);
  const weekShifts = shifts.filter((s) => toLocal(s.startAt).date >= week && toLocal(s.startAt).date < weekEnd).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const flagged = shifts.filter((s) => s.needsReview || isLikelyForgotten(s, now));
  return (
    <Panel title={u.name} sub={`Week total ${fmtHours(totals.workedMs)} · on jobs ${fmtHours(totals.jobMs)} · other (driving/shop) ${fmtHours(totals.workedMs - totals.jobMs)}`}>
      <div className="stack">
        {owner && flagged.map((s) => (
          <Callout key={s.id} tone="warn" title={s.needsReview ? "Needs review" : "Possible forgotten clock-out"} action={<div className="row">{s.needsReview && <Button size="sm" icon={faCheck} onClick={() => run(A.approveShiftReview, { shiftId: s.id }, { success: "Marked as reviewed" })}>Looks right</Button>}<Button size="sm" icon={faPen} onClick={() => setEdit(s)}>Correct</Button></div>}>
            {s.needsReview ?? `Clocked in ${fmtInstant(s.startAt, { weekday: true })} and never clocked out.`}
          </Callout>
        ))}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {totals.days.map((d) => (
                  <th key={d.date} className="r">{weekdayName(d.date)} {fmtDate(d.date)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>{totals.days.map((d) => <td key={d.date} className="r">{d.workedMs ? fmtHours(d.workedMs) : "—"}</td>)}</tr>
              <tr>{totals.days.map((d) => <td key={d.date} className="r muted small">{d.jobMs ? `${fmtHours(d.jobMs)} jobs` : ""}</td>)}</tr>
            </tbody>
          </table>
        </div>
        {weekShifts.length === 0 ? (
          <p className="muted small">No shifts this week.</p>
        ) : (
          <ul className="list" style={{ border: "1px solid var(--line)", borderRadius: "var(--radius)" }}>
            {weekShifts.map((s) => {
              const jobs = entries.filter((e) => e.shiftId === s.id);
              return (
                <li key={s.id} className="list-item" style={{ alignItems: "flex-start" }}>
                  <div className="grow">
                    <div className="list-title">{fmtInstant(s.startAt, { weekday: true })} → {s.endAt ? fmtInstant(s.endAt) : <Chip tone="ok">still clocked in</Chip>}</div>
                    {jobs.map((e) => {
                      const j = byId(state.jobs, e.jobId);
                      return <div key={e.id} className="list-sub">Job #{j?.number} {byId(state.customers, j?.customerId ?? "")?.name}: {fmtInstant(e.startAt).split(", ")[1]}–{e.endAt ? fmtInstant(e.endAt).split(", ")[1] : "now"} ({e.source})</div>;
                    })}
                    {s.edits.map((ed, i) => (
                      <div key={i} className="list-sub">✎ {byId(state.users, ed.by)?.name} changed {ed.field} {ed.from ? `from ${fmtInstant(ed.from)} ` : ""}to {ed.to ? fmtInstant(ed.to) : "—"} on {fmtInstant(ed.at)} — “{ed.reason}”</div>
                    ))}
                  </div>
                  {owner && <Button size="sm" variant="ghost" icon={faPen} onClick={() => setEdit(s)}>Correct</Button>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {edit && <CorrectModal shift={edit} onClose={() => setEdit(null)} />}
    </Panel>
  );
}

function CorrectModal({ shift, onClose }: { shift: Shift; onClose: () => void }) {
  const { state, run } = useDemo();
  const [start, setStart] = useState(toLocal(shift.startAt).dateTime);
  const [end, setEnd] = useState(shift.endAt ? toLocal(shift.endAt).dateTime : `${toLocal(shift.startAt).date}T16:30`);
  const [reason, setReason] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title={`Correct ${byId(state.users, shift.userId)?.name}'s shift`}
      sub="The original times, who changed them and why are kept."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!reason.trim()} onClick={async () => { if (await run(A.correctShift, { shiftId: shift.id, startAt: localToInstant(start), endAt: end ? localToInstant(end) : undefined, reason }, { success: "Shift corrected" })) onClose(); }}>Save correction</Button></>}
    >
      <div className="stack">
        <div className="form-grid">
          <Field label="Clock in">{(id) => <input id={id} type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
          <Field label="Clock out">{(id) => <input id={id} type="datetime-local" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
        </div>
        <Field label="Reason (required)">{(id) => <input id={id} className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Forgot to clock out; left at 4:30" />}</Field>
      </div>
    </Modal>
  );
}
