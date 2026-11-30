// Choose when a visit happens: next open slot (automatic rules), an exact time (with live rule
// checks), or leave it in Needs scheduling. Exceptions always need an explicit owner note.

import { faCalendarCheck, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import type { AppState } from "../domain/state";
import type { ID, LocalDate } from "../domain/types";
import { checkBooking, findNextSlot, needsOverride } from "../domain/scheduling";
import { fmtDateTimeLocal, fmtRange, fmtTime, joinDateTime } from "../domain/time";
import { scheduleContext } from "../data/actions/common";
import type { When } from "../data/actions";
import { Callout, Field, Icon, Segmented } from "../ui/components";

export function WhenPicker({ state, value, onChange, durationMin, excludeVisitId, nowLocal, today, allowUnscheduled = true, targetDate }: { state: AppState; value: When; onChange: (w: When) => void; durationMin: number; excludeVisitId?: ID; nowLocal: string; today: LocalDate; allowUnscheduled?: boolean; targetDate?: LocalDate }) {
  const rules = state.settings.schedule;
  const sctx = scheduleContext(state);
  const modeOptions = [
    { value: "auto" as const, label: "Next open slot" },
    { value: "manual" as const, label: "Pick a time" },
    ...(allowUnscheduled ? [{ value: "unscheduled" as const, label: "Leave unscheduled" }] : []),
  ];
  const setMode = (m: When["mode"]) => {
    if (m === "auto") onChange({ mode: "auto", fromDate: targetDate ?? today });
    else if (m === "manual") onChange({ mode: "manual", start: joinDateTime(targetDate && targetDate > today ? targetDate : today, "09:00") });
    else onChange({ mode: "unscheduled" });
  };

  let preview = null;
  if (value.mode === "auto") {
    const fromDate = value.fromDate ?? today;
    const fromDT = joinDateTime(fromDate, rules.autoStart);
    const slot = durationMin > 0 ? findNextSlot(sctx, { from: fromDT > nowLocal ? fromDT : nowLocal, durationMin, excludeVisitId, extended: value.extended }) : null;
    preview = (
      <div className="stack-sm">
        <div className="form-grid">
          <Field label="Earliest date">{(id) => <input id={id} type="date" className="input" value={fromDate} min={today} onChange={(e) => onChange({ ...value, fromDate: e.target.value })} />}</Field>
          <label className="check-inline" style={{ alignSelf: "end", minHeight: 44 }}>
            <input type="checkbox" checked={!!value.extended} onChange={(e) => onChange({ ...value, extended: e.target.checked })} /> Allow extended hours (to {fmtTime(rules.extendedEnd)})
          </label>
        </div>
        {slot?.ok && (
          <Callout tone="ok" title={<><Icon icon={faCalendarCheck} /> {fmtDateTimeLocal(slot.start, { weekday: true, year: true })} · {fmtRange(slot.start, durationMin)}</>}>
            First opening that fits the whole visit, the {rules.gapMin}-minute gap, working days and closed dates.
            {targetDate && slot.start.slice(0, 10) !== targetDate && " The target date wasn't available, so it moved to the next fitting slot."}
          </Callout>
        )}
        {slot && !slot.ok && <Callout tone="warn" title="No slot fits — it will go to Needs scheduling">{slot.reason}</Callout>}
      </div>
    );
  } else if (value.mode === "manual") {
    const date = value.start.slice(0, 10);
    const time = value.start.slice(11, 16);
    const issues = durationMin > 0 ? checkBooking(sctx, { start: value.start, durationMin, excludeVisitId, extended: value.extended, nowLocal }) : [];
    const exception = needsOverride(issues);
    preview = (
      <div className="stack-sm">
        <div className="form-grid">
          <Field label="Date">{(id) => <input id={id} type="date" className="input" value={date} onChange={(e) => onChange({ ...value, start: joinDateTime(e.target.value, time) })} />}</Field>
          <Field label="Exact start time">{(id) => <input id={id} type="time" step={900} className="input" value={time} onChange={(e) => onChange({ ...value, start: joinDateTime(date, e.target.value) })} />}</Field>
        </div>
        <label className="check-inline">
          <input type="checkbox" checked={!!value.extended} onChange={(e) => onChange({ ...value, extended: e.target.checked })} /> Extended hours — allow ending up to {fmtTime(rules.extendedEnd)}
        </label>
        {issues.length === 0 && durationMin > 0 && <Callout tone="ok" title={`${fmtDateTimeLocal(value.start, { weekday: true })} · ${fmtRange(value.start, durationMin)}`}>Fits the schedule rules.</Callout>}
        {issues.length > 0 && (
          <Callout tone={exception ? "bad" : "warn"} title={exception ? "This time breaks a scheduling rule" : "Extended hours"}>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {issues.map((i) => (
                <li key={i.message}>{i.message}</li>
              ))}
            </ul>
          </Callout>
        )}
        {exception && (
          <Field label={<><Icon icon={faTriangleExclamation} /> Book anyway as an owner exception — note required</>} hint="Nothing is double-booked or moved without this explicit note. It shows as a conflict on the schedule.">
            {(id) => <textarea id={id} className="textarea" value={value.overrideNote ?? ""} onChange={(e) => onChange({ ...value, overrideNote: e.target.value })} placeholder="e.g. Customer can only do this time; Jordan starts the other job." />}
          </Field>
        )}
      </div>
    );
  } else {
    preview = <p className="muted">The visit goes to Needs scheduling. Nothing is booked until an owner picks a time.</p>;
  }

  return (
    <div className="stack-sm">
      <Segmented label="When" options={modeOptions} value={value.mode} onChange={setMode} />
      {preview}
    </div>
  );
}

export function whenBlocked(state: AppState, when: When, durationMin: number, excludeVisitId: ID | undefined, nowLocal: string): boolean {
  if (when.mode !== "manual") return false;
  const issues = checkBooking(scheduleContext(state), { start: when.start, durationMin, excludeVisitId, extended: when.extended, nowLocal });
  return needsOverride(issues) && !when.overrideNote?.trim();
}
