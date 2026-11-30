import { useEffect, useMemo, useState } from "react";
import { faCalendarPlus, faChevronLeft, faChevronRight, faBan, faTriangleExclamation, faTrash } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { Visit } from "../domain/types";
import { can } from "../domain/permissions";
import { addDays, fmtDate, fmtRange, fmtTime, startOfWeek, toMinutes, weekday, weekdayName } from "../domain/time";
import { closedDateFor } from "../domain/scheduling";
import { conflictsBetween, needsScheduling, visitsOn } from "../data/selectors";
import { AppointmentForm } from "../components/AppointmentForm";
import { VisitDrawer } from "../components/VisitDrawer";
import { Button, Callout, Chip, Field, Icon, Modal, PageHeader, Panel, Segmented } from "../ui/components";

const START_HOUR = 8;
const END_HOUR = 17;
const HOUR_PX = 58;

function useNarrow() {
  const q = "(max-width: 760px)";
  const [n, setN] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const h = () => setN(m.matches);
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, []);
  return n;
}

export default function Schedule() {
  const { state, today, me, run } = useDemo();
  const narrow = useNarrow();
  const [weekStart, setWeekStart] = useState(startOfWeek(today));
  const [view, setView] = useState<"week" | "list">(narrow ? "list" : "week");
  useEffect(() => setView(narrow ? "list" : "week"), [narrow]);
  const [newOpen, setNewOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [visitId, setVisitId] = useState<string | undefined>();
  const owner = can(me, "manage-schedule");

  const allDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const days = allDays.filter((d) => weekday(d) >= 1 && weekday(d) <= 5 || visitsOn(state, d).length > 0);
  const conflicts = useMemo(() => conflictsBetween(state, today, addDays(today, 60)), [state, today]);
  const conflictIds = new Set(conflicts.flatMap((c) => c.visitIds));
  const unsched = needsScheduling(state);
  const upcomingClosed = state.closedDates.filter((c) => c.date >= today).slice(0, 6);

  return (
    <div className="stack">
      <PageHeader
        title="Schedule"
        sub={`Shared crew schedule · automatic booking Mon–Fri ${fmtTime(state.settings.schedule.autoStart)}–${fmtTime(state.settings.schedule.autoEnd)} ET, ${state.settings.schedule.gapMin}-minute gaps`}
        actions={
          owner && (
            <>
              <Button icon={faBan} onClick={() => setBlockOpen(true)}>Block time</Button>
              <Button variant="primary" icon={faCalendarPlus} onClick={() => setNewOpen(true)}>New appointment</Button>
            </>
          )
        }
      />

      {(unsched.length > 0 || conflicts.length > 0) && (
        <div className="grid-2-even">
          {unsched.length > 0 && (
            <Panel title="Needs scheduling" sub="Nothing fit automatically — never split or double-booked" flush>
              <ul className="list">
                {unsched.map((v) => {
                  const j = byId(state.jobs, v.jobId)!;
                  return (
                    <li key={v.id}>
                      <button type="button" className="list-item" onClick={() => setVisitId(v.id)}>
                        <span className={`kind-dot ${j.kind}`} />
                        <div className="grow">
                          <div className="list-title">{byId(state.customers, j.customerId)?.name} · {j.title}</div>
                          <div className="list-sub">{v.needsSchedulingReason}</div>
                        </div>
                        {owner && <span className="link small">Find a time</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
          {conflicts.length > 0 && (
            <Panel title={<><Icon icon={faTriangleExclamation} /> Conflicts</>} sub="Booked as owner exceptions — review the notes" flush>
              <ul className="list">
                {conflicts.map((c, i) => (
                  <li key={i}>
                    <button type="button" className="list-item" onClick={() => setVisitId(c.visitIds[0])}>
                      <div className="grow">
                        <div className="list-title">{fmtDate(c.date, { weekday: true })}: {c.message}</div>
                        {c.notes.map((n) => (
                          <div key={n} className="list-sub">Note: {n}</div>
                        ))}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}

      <div className="toolbar">
        <Button size="sm" icon={faChevronLeft} aria-label="Previous week" onClick={() => setWeekStart(addDays(weekStart, -7))} />
        <Button size="sm" onClick={() => setWeekStart(startOfWeek(today))}>This week</Button>
        <Button size="sm" icon={faChevronRight} aria-label="Next week" onClick={() => setWeekStart(addDays(weekStart, 7))} />
        <strong>
          {fmtDate(weekStart)} – {fmtDate(addDays(weekStart, 6), { year: true })}
        </strong>
        <input type="date" className="input input-sm" style={{ width: 160 }} aria-label="Go to date" onChange={(e) => e.target.value && setWeekStart(startOfWeek(e.target.value))} />
        <span className="grow" />
        <Segmented label="View" value={view} onChange={setView} options={[{ value: "week", label: "Week" }, { value: "list", label: "List" }]} />
      </div>

      {view === "week" ? (
        <div className="table-wrap">
          <div className="week" style={{ ["--days" as string]: days.length, ["--hour" as string]: `${HOUR_PX}px` }}>
            <div className="week-head" style={{ borderLeft: 0 }} />
            {days.map((d) => (
              <div key={d} className={`week-head ${d === today ? "today" : ""}`}>
                {weekdayName(d)} {fmtDate(d)}
                {closedDateFor(state, d) && <div className="muted">Closed</div>}
              </div>
            ))}
            <div className="time-col" style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}>
              {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                <span key={i} style={{ top: i * HOUR_PX + (i === 0 ? 8 : 0) }}>{fmtTime(`${String(START_HOUR + i).padStart(2, "0")}:00`)}</span>
              ))}
            </div>
            {days.map((d) => (
              <DayColumn key={d} date={d} conflictIds={conflictIds} onOpen={setVisitId} />
            ))}
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>Shaded band = automatic booking window (9–3). Extended hours to 5 PM are an explicit owner choice. Red outline = conflict.</p>
        </div>
      ) : (
        <div className="day-list">
          {allDays.map((d) => {
            const vs = visitsOn(state, d);
            const blocks = state.blocks.filter((b) => b.date === d);
            const closed = closedDateFor(state, d);
            if (!vs.length && !blocks.length && !closed && (weekday(d) === 0 || weekday(d) === 6)) return null;
            return (
              <div key={d} className="day-group">
                <h3 className="day-title">
                  {fmtDate(d, { weekday: true })} {d === today && <Chip tone="brand">Today</Chip>} {closed && <Chip>{closed.label}</Chip>}
                </h3>
                {vs.length === 0 && blocks.length === 0 && <p className="muted small">Open</p>}
                {vs.map((v) => (
                  <VisitRow key={v.id} v={v} conflict={conflictIds.has(v.id)} onOpen={setVisitId} />
                ))}
                {blocks.map((b) => (
                  <div key={b.id} className="visit-row" style={{ cursor: "default" }}>
                    <span className="kind-dot block" />
                    <span className="visit-time">{b.start ? `${fmtTime(b.start)}–${fmtTime(b.end!)}` : "All day"}</span>
                    <span className="grow">Unavailable: {b.note}</span>
                    {owner && <Button size="sm" variant="ghost" icon={faTrash} aria-label="Remove block" onClick={() => run(A.removeBlock, { blockId: b.id }, { success: "Block removed" })} />}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      <Panel title="Upcoming closed dates" sub={<>Sample settings — Hoffman's real holiday policy hasn't been supplied. Edit in Settings.</>}>
        <div className="row wrap">
          {upcomingClosed.map((c) => (
            <Chip key={c.id} tone={c.sample ? undefined : "ink"}>{fmtDate(c.date, { weekday: true, year: true })} · {c.label}</Chip>
          ))}
        </div>
      </Panel>

      <AppointmentForm open={newOpen} onClose={() => setNewOpen(false)} />
      <BlockForm open={blockOpen} onClose={() => setBlockOpen(false)} />
      <VisitDrawer visitId={visitId} onClose={() => setVisitId(undefined)} />
    </div>
  );
}

function DayColumn({ date, conflictIds, onOpen }: { date: string; conflictIds: Set<string>; onOpen: (id: string) => void }) {
  const { state } = useDemo();
  const closed = closedDateFor(state, date);
  const vs = visitsOn(state, date);
  const blocks = state.blocks.filter((b) => b.date === date);
  const top = (min: number) => ((min - START_HOUR * 60) / 60) * HOUR_PX;
  const s = state.settings.schedule;
  // Overlapping (conflicting) visits sit side by side.
  const lanes = new Map<string, number>();
  vs.forEach((v, i) => {
    const sv = toMinutes(v.start!.slice(11, 16));
    const prev = vs.slice(0, i).find((p) => {
      const sp = toMinutes(p.start!.slice(11, 16));
      return sv < sp + p.durationMin && sv + v.durationMin > sp;
    });
    lanes.set(v.id, prev ? (lanes.get(prev.id) === 1 ? 0 : 1) : 0);
    if (prev && !lanes.has(`${prev.id}:split`)) lanes.set(`${prev.id}:split`, 1);
  });
  return (
    <div className={`day-col ${closed ? "closed" : ""}`} style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}>
      {!closed && <div className="auto-window" style={{ top: top(toMinutes(s.autoStart)), height: ((toMinutes(s.autoEnd) - toMinutes(s.autoStart)) / 60) * HOUR_PX }} />}
      {closed && <div className="closed-label">{closed.label}{closed.sample ? " (sample)" : ""}</div>}
      {blocks.map((b) => {
        const st = b.start ? toMinutes(b.start) : START_HOUR * 60;
        const en = b.end ? toMinutes(b.end) : END_HOUR * 60;
        return (
          <div key={b.id} className="block" style={{ top: top(st), height: ((en - st) / 60) * HOUR_PX }}>
            Unavailable · {b.note}
          </div>
        );
      })}
      {vs.map((v) => {
        const j = byId(state.jobs, v.jobId)!;
        const st = toMinutes(v.start!.slice(11, 16));
        const lane = lanes.get(v.id) ?? 0;
        const split = lanes.has(`${v.id}:split`) || lane === 1;
        return (
          <button
            key={v.id}
            type="button"
            className={`appt ${j.kind} ${v.status === "completed" ? "done" : ""} ${conflictIds.has(v.id) ? "conflict" : ""} ${split ? (lane === 1 ? "half-2" : "half") : ""}`}
            style={{ top: top(st), height: Math.max(26, (v.durationMin / 60) * HOUR_PX - 3) }}
            onClick={() => onOpen(v.id)}
            title={`${fmtRange(v.start!, v.durationMin)} ${byId(state.customers, j.customerId)?.name} — ${j.title}`}
          >
            <b>{fmtRange(v.start!, v.durationMin)}</b>
            <div>{byId(state.customers, j.customerId)?.name}</div>
            <div className="muted">{j.title}</div>
          </button>
        );
      })}
    </div>
  );
}

function VisitRow({ v, conflict, onOpen }: { v: Visit; conflict: boolean; onOpen: (id: string) => void }) {
  const { state, today } = useDemo();
  const j = byId(state.jobs, v.jobId)!;
  const p = byId(state.properties, j.propertyId)!;
  return (
    <button type="button" className="visit-row" onClick={() => onOpen(v.id)} style={conflict ? { borderColor: "var(--bad)" } : undefined}>
      <span className={`kind-dot ${j.kind}`} />
      <span className="visit-time">{fmtRange(v.start!, v.durationMin)}</span>
      <span className="grow">
        <span className="strong">{byId(state.customers, j.customerId)?.name}</span>
        <span className="muted small" style={{ display: "block" }}>{j.title} · {p.address.line1}</span>
        {conflict && <Chip tone="bad">Conflict</Chip>}
      </span>
      {v.status === "completed" && <Chip tone="ok">Done</Chip>}
      {v.start && v.start.slice(0, 10) < today && v.status === "scheduled" && <Chip tone="warn">Past</Chip>}
    </button>
  );
}

function BlockForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { run, today } = useDemo();
  const [date, setDate] = useState(today);
  const [allDay, setAllDay] = useState(false);
  const [start, setStart] = useState("13:00");
  const [end, setEnd] = useState("15:00");
  const [note, setNote] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Block unavailable time"
      sub="Internal only: included in Jacob's agenda and conflict checks; customers aren't notified."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!note.trim()} onClick={async () => { if (await run(A.addBlock, { date, start: allDay ? undefined : start, end: allDay ? undefined : end, note }, { success: "Time blocked" })) { setNote(""); onClose(); } }}>Block time</Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-grid">
          <Field label="Date">{(id) => <input id={id} type="date" className="input" value={date} min={today} onChange={(e) => setDate(e.target.value)} />}</Field>
          <label className="check-inline" style={{ alignSelf: "end", minHeight: 44 }}>
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
          </label>
          {!allDay && (
            <>
              <Field label="From">{(id) => <input id={id} type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
              <Field label="To">{(id) => <input id={id} type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
            </>
          )}
        </div>
        <Field label="Note">{(id) => <input id={id} className="input" value={note} placeholder="e.g. Supply house pickup" onChange={(e) => setNote(e.target.value)} />}</Field>
        <Callout>The 30-minute gap also applies around blocked time (proposed default).</Callout>
      </div>
    </Modal>
  );
}
