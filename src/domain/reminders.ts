// Reminder planning and reconciliation.
//
// Each reminder has a deterministic key tied to the exact thing it is about (visit + its start
// time, quote + version, agreement term, agenda date). After every change we compare what
// *should* be queued with what *is* queued:
//   - new occurrences are queued as pending,
//   - pending ones whose subject changed (rescheduled, canceled, approved, reissued, renewed)
//     are canceled with a reason,
//   - pending ones whose event already passed are skipped (never sent late),
//   - nothing with the same key is ever queued twice.
// "Run due reminders" sends pending reminders whose time has come (simulated delivery).
//
// The browser demo can only do this while it is open. Production runs the same logic on a
// server scheduler with real email/SMS providers.

import type { AppState } from "./state";
import { byId } from "./state";
import type { Customer, ID, Instant, Job, LocalDate, Notification, Recipient, Reminder, ReminderKind, Visit } from "./types";
import { addDays, fmtDate, fmtDateTimeLocal, fmtRange, fmtTime, HOUR, localDateOf, localToMs, splitDateTime } from "./time";
import { currentVersion, approvedVersion } from "./billing";
import { closedDateFor, isWorkDay } from "./scheduling";

export interface PlannedReminder {
  key: string;
  kind: ReminderKind;
  dueAt: Instant;
  /** After this, the reminder is pointless and is skipped instead of sent. */
  eventAt: Instant;
  recipients: Recipient[];
  subject: string;
  body: string;
  link?: string;
  refs: Reminder["refs"];
}

export const REMINDER_KIND_LABEL: Record<ReminderKind, string> = {
  "appointment-24h": "Appointment · 24 hours before",
  "appointment-1h": "Appointment · 1 hour before",
  "appointment-confirmation": "Appointment confirmation",
  "renewal-30d": "Agreement renewal · 30 days before",
  "quote-expiring": "Quote expiring · 3 days before",
  "daily-agenda": "Daily agenda",
};

const iso = (ms: number) => new Date(ms).toISOString();

export function jacob(state: AppState) {
  return state.users.find((u) => u.receivesCrewNotices) ?? state.users[0];
}

const customerRecipient = (c: Customer): Recipient => ({ kind: "customer", id: c.id, name: c.name });

export function portalLink(c: Customer, path = ""): string {
  return `/portal/${c.portalToken}${path}`;
}

export const JOB_KIND_LABEL: Record<Job["kind"], string> = {
  maintenance: "Maintenance",
  repair: "Repair / service call",
  installation: "Installation",
};

export function visitLabel(state: AppState, v: Visit): string {
  const job = byId(state.jobs, v.jobId);
  const customer = job && byId(state.customers, job.customerId);
  return `${customer?.name ?? "Customer"} · ${job ? JOB_KIND_LABEL[job.kind].split(" /")[0] : "Visit"}`;
}

/** Everything that should exist as a reminder right now, given the records. */
export function planReminders(state: AppState, now: Instant): PlannedReminder[] {
  const out: PlannedReminder[] = [];
  const r = state.settings.reminders;
  const boss = jacob(state);
  const bossR: Recipient = { kind: "staff", id: boss.id, name: boss.name };
  const nowMs = Date.parse(now);

  // Appointments (customer visits only — time blocks are internal and never notify customers).
  for (const v of state.visits) {
    if (v.status !== "scheduled" || !v.start) continue;
    const job = byId(state.jobs, v.jobId);
    if (!job || job.status === "canceled") continue;
    const customer = byId(state.customers, job.customerId);
    const property = byId(state.properties, job.propertyId);
    if (!customer || !property) continue;
    const startMs = localToMs(v.start);
    const scheduledMs = v.scheduledAt ? Date.parse(v.scheduledAt) : 0;
    const when = `${fmtDateTimeLocal(v.start)} (${fmtRange(v.start, v.durationMin)})`;
    const what = JOB_KIND_LABEL[job.kind];
    const base = {
      eventAt: iso(startMs),
      recipients: [customerRecipient(customer), bossR],
      link: portalLink(customer, "/appointments"),
      refs: { visitId: v.id, jobId: job.id, customerId: customer.id },
    };
    const due24 = startMs - r.appointmentHoursBefore * HOUR;
    if (r.confirmWhenUnder24h && scheduledMs > due24) {
      out.push({
        ...base,
        key: `appt-confirm:${v.id}:${v.start}`,
        kind: "appointment-confirmation",
        dueAt: iso(Math.max(scheduledMs, 0)),
        subject: `Appointment confirmed: ${when}`,
        body: `${what} at ${property.address.line1} is booked for ${when}. Booked less than 24 hours ahead, so this confirmation replaces the 24-hour reminder.`,
      });
    } else {
      out.push({
        ...base,
        key: `appt-24h:${v.id}:${v.start}`,
        kind: "appointment-24h",
        dueAt: iso(due24),
        subject: `Reminder: Hoffman HVAC visit ${when}`,
        body: `${what} at ${property.address.line1} tomorrow, ${when}. Reply in your portal if anything changes.`,
      });
    }
    if (job.kind === "repair" || job.kind === "installation") {
      const due1 = startMs - r.serviceExtraHoursBefore * HOUR;
      if (scheduledMs <= due1) {
        out.push({
          ...base,
          key: `appt-1h:${v.id}:${v.start}`,
          kind: "appointment-1h",
          dueAt: iso(due1),
          subject: `Hoffman HVAC arriving in about an hour`,
          body: `Your ${what.toLowerCase()} at ${property.address.line1} is scheduled for ${fmtTime(splitDateTime(v.start).time)} today.`,
        });
      }
    }
  }

  // Quote expiration: three days before, for the current sent (unapproved) version.
  for (const q of state.quotes) {
    const cur = currentVersion(q);
    if (cur.status !== "sent" || !cur.expiresOn) continue;
    const customer = byId(state.customers, q.customerId);
    if (!customer) continue;
    out.push({
      key: `quote-exp:${q.id}:v${cur.version}`,
      kind: "quote-expiring",
      dueAt: iso(localToMs(`${addDays(cur.expiresOn, -state.settings.quotes.expiryReminderDays)}T09:00`)),
      eventAt: iso(localToMs(`${addDays(cur.expiresOn, 1)}T00:00`)),
      recipients: [customerRecipient(customer), bossR],
      subject: `Quote ${q.number} expires ${fmtDate(cur.expiresOn, { weekday: true })}`,
      body: `${q.title}: the quote is valid through ${fmtDate(cur.expiresOn, { year: true })}. Approve it in the portal before then, or ask us to reissue it.`,
      link: portalLink(customer, `/quotes/${q.id}`),
      refs: { quoteId: q.id, customerId: customer.id },
    });
  }

  // Agreement renewal: 30 days before expiration, unless that term was already renewed (paid).
  for (const t of state.terms) {
    if (t.status !== "active" || !t.endDate) continue;
    const agreement = byId(state.agreements, t.agreementId);
    if (!agreement || agreement.canceledAt) continue;
    const renewedPaid = state.terms.some((n) => n.renewsTermId === t.id && (n.status === "active" || n.status === "ended"));
    if (renewedPaid) continue;
    const customer = byId(state.customers, agreement.customerId);
    if (!customer) continue;
    out.push({
      key: `renewal:${t.id}`,
      kind: "renewal-30d",
      dueAt: iso(localToMs(`${addDays(t.endDate, -state.settings.agreements.renewalReminderDays)}T09:00`)),
      eventAt: iso(localToMs(`${t.endDate}T00:00`)),
      recipients: [customerRecipient(customer), bossR],
      subject: `Maintenance agreement ${agreement.number} renews ${fmtDate(t.endDate, { year: true })}`,
      body: `Your maintenance agreement covering ${t.systemIds.length} system${t.systemIds.length === 1 ? "" : "s"} ends ${fmtDate(t.endDate, { year: true })}. Renewal is never charged automatically; we'll send a renewal invoice when you're ready.`,
      link: portalLink(customer, "/home"),
      refs: { termId: t.id, customerId: customer.id },
    });
  }

  // Daily agenda for Jacob: today and the next working day.
  const today = localDateOf(nowMs);
  const agendaDays: LocalDate[] = [];
  for (let i = 0; i < 7 && agendaDays.length < 2; i++) {
    const d = addDays(today, i);
    if (isWorkDay(state.settings.schedule, d) && !closedDateFor(state, d)) agendaDays.push(d);
  }
  for (const d of agendaDays) {
    out.push({
      key: `agenda:${d}`,
      kind: "daily-agenda",
      dueAt: iso(localToMs(`${d}T${r.agendaTime}`)),
      eventAt: iso(localToMs(`${addDays(d, 1)}T00:00`)),
      recipients: [bossR],
      subject: `Today's agenda · ${fmtDate(d, { weekday: true })}`,
      body: agendaText(state, d),
      refs: { date: d },
    });
  }
  return out;
}

export function agendaText(state: AppState, date: LocalDate): string {
  const items: { start: string; text: string }[] = [];
  for (const v of state.visits) {
    if (v.status !== "scheduled" || !v.start || v.start.slice(0, 10) !== date) continue;
    const job = byId(state.jobs, v.jobId);
    const property = job && byId(state.properties, job.propertyId);
    items.push({ start: v.start, text: `${fmtRange(v.start, v.durationMin)} ${visitLabel(state, v)} — ${property?.address.line1 ?? ""}` });
  }
  for (const b of state.blocks) {
    if (b.date !== date) continue;
    items.push({ start: `${date}T${b.start ?? "00:00"}`, text: `${b.start ? `${fmtTime(b.start)}–${fmtTime(b.end ?? "23:59")}` : "All day"} Unavailable: ${b.note}` });
  }
  items.sort((a, b) => a.start.localeCompare(b.start));
  return items.length ? items.map((i) => `• ${i.text}`).join("\n") : "No appointments on the schedule.";
}

/** Why a pending reminder is no longer wanted. */
function cancelReason(state: AppState, r: Reminder): string {
  if (r.refs.visitId) {
    const v = byId(state.visits, r.refs.visitId);
    if (!v || v.status === "canceled") return "Appointment canceled";
    if (v.status === "needs-scheduling") return "Appointment moved to Needs scheduling";
    if (v.status === "completed") return "Visit completed";
    if (v.start && !r.key.endsWith(v.start)) return `Appointment rescheduled to ${fmtDateTimeLocal(v.start)}`;
    return "Appointment changed";
  }
  if (r.refs.quoteId) {
    const q = byId(state.quotes, r.refs.quoteId);
    if (!q) return "Quote removed";
    if (approvedVersion(q) && currentVersion(q).status === "approved") return "Quote approved";
    return "Quote reissued or revised (new version)";
  }
  if (r.refs.termId) {
    const term = byId(state.terms, r.refs.termId);
    const agreement = term && byId(state.agreements, term.agreementId);
    if (!term || agreement?.canceledAt) return "Agreement canceled";
    return "Agreement renewed (renewal paid)";
  }
  if (r.kind === "daily-agenda") return "No longer a working day (closed date)";
  return "No longer needed";
}

/** Bring the reminder queue in line with the records. Pure. */
export function syncReminders(state: AppState, now: Instant, newId: (p: string) => ID): AppState {
  const planned = planReminders(state, now);
  const plannedByKey = new Map(planned.map((p) => [p.key, p]));
  const existingKeys = new Set(state.reminders.map((r) => r.key));
  let changed = false;

  const reminders = state.reminders.map((r) => {
    if (r.status !== "pending") return r;
    const p = plannedByKey.get(r.key);
    if (!p) {
      changed = true;
      // An agenda for a day that's over simply ages out; anything else was changed by someone.
      const passed = r.kind === "daily-agenda" && !!r.refs.date && r.refs.date < localDateOf(now);
      return passed
        ? { ...r, status: "skipped" as const, resolvedAt: now, reason: "Not sent: its day passed before reminders ran (the demo only runs while open)" }
        : { ...r, status: "canceled" as const, resolvedAt: now, reason: cancelReason(state, r) };
    }
    if (Date.parse(p.eventAt) <= Date.parse(now)) {
      changed = true;
      return { ...r, status: "skipped" as const, resolvedAt: now, reason: "Not sent: the event time passed before reminders ran (the demo only runs while open)" };
    }
    if (p.body !== r.body || p.subject !== r.subject || p.dueAt !== r.dueAt) {
      changed = true;
      return { ...r, body: p.body, subject: p.subject, dueAt: p.dueAt };
    }
    return r;
  });

  const added: Reminder[] = [];
  for (const p of planned) {
    if (existingKeys.has(p.key)) continue;
    if (Date.parse(p.eventAt) <= Date.parse(now)) continue; // history: never queue for past events
    added.push({ id: newId("rem"), key: p.key, kind: p.kind, dueAt: p.dueAt, status: "pending", recipients: p.recipients, subject: p.subject, body: p.body, link: p.link, refs: p.refs, createdAt: now });
  }
  if (!changed && added.length === 0) return state;
  return { ...state, reminders: [...reminders, ...added] };
}

/** Simulated delivery: one notification per recipient per enabled channel. */
export function deliveriesFor(state: AppState, rec: Recipient, input: { kind: Notification["kind"]; subject: string; body: string; smsBody?: string; link?: string; reminderId?: ID; attachment?: Notification["attachment"] }, now: Instant, newId: (p: string) => ID): Notification[] {
  const { smsBody, ...msg } = input;
  const sms = { ...msg, body: smsBody ?? msg.body, attachment: undefined };
  const out: Notification[] = [];
  if (rec.kind === "customer") {
    const c = byId(state.customers, rec.id);
    if (!c) return out;
    if (c.notify.email) out.push({ id: newId("ntf"), ...msg, channel: "email", to: { name: c.billing.contactName || c.name, address: c.billing.email, kind: "customer", id: c.id }, at: now, status: "simulated" });
    if (c.notify.sms) out.push({ id: newId("ntf"), ...sms, channel: "sms", to: { name: c.billing.contactName || c.name, address: c.billing.phone, kind: "customer", id: c.id }, at: now, status: "simulated" });
  } else {
    const u = byId(state.users, rec.id);
    if (!u) return out;
    const ch = u.receivesCrewNotices ? state.settings.reminders.jacobChannels : { email: true, sms: false };
    if (ch.email) out.push({ id: newId("ntf"), ...msg, channel: "email", to: { name: u.name, address: u.email, kind: "staff", id: u.id }, at: now, status: "simulated" });
    if (ch.sms) out.push({ id: newId("ntf"), ...sms, channel: "sms", to: { name: u.name, address: u.phone, kind: "staff", id: u.id }, at: now, status: "simulated" });
  }
  return out;
}

/** Send every pending reminder whose time has come. Repeat-safe: sent reminders are never resent. */
export function runDueReminders(state: AppState, now: Instant, newId: (p: string) => ID): { state: AppState; sent: number } {
  let next = syncReminders(state, now, newId);
  const nowMs = Date.parse(now);
  const notifications: Notification[] = [];
  let sent = 0;
  const reminders = next.reminders.map((r) => {
    if (r.status !== "pending" || Date.parse(r.dueAt) > nowMs) return r;
    sent++;
    for (const rec of r.recipients) {
      notifications.push(...deliveriesFor(next, rec, { kind: r.kind, subject: r.subject, body: r.body, link: rec.kind === "customer" ? r.link : undefined, reminderId: r.id }, now, newId));
    }
    return { ...r, status: "sent" as const, resolvedAt: now };
  });
  if (sent === 0) return { state: next, sent };
  next = { ...next, reminders, notifications: [...notifications.reverse(), ...next.notifications] };
  return { state: next, sent };
}
