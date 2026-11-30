import { Link } from "react-router-dom";
import { faCamera, faBoxOpen, faCircleCheck, faPlay, faArrowRight, faPhone, faDiamondTurnRight, faFileInvoiceDollar, faHandHoldingDollar, faCalendarXmark, faComments, faBell, faFileSignature, faLocationDot } from "@fortawesome/free-solid-svg-icons";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import type { Job, Visit } from "../domain/types";
import { can, fieldJobView } from "../domain/permissions";
import { openJobEntryFor, openShiftFor } from "../domain/timeclock";
import { freshness } from "../domain/location";
import { addDays, fmtAgo, fmtDate, fmtInstant, fmtRange, localToMs, relativeDay } from "../domain/time";
import { REMINDER_KIND_LABEL } from "../domain/reminders";
import { computeTotals, quoteState, currentVersion } from "../domain/billing";
import { fmtMoney } from "../domain/money";
import { depositsAwaiting, needsScheduling, pendingReminders, readyToInvoice, unreadConversations, visitsOn, openInvoices } from "../data/selectors";
import { ClockCard } from "../components/ClockCard";
import { AddressBlock, KindChip, JobStatusChip, TeamNotes, directionsUrl } from "../components/common";
import { Button, Callout, Chip, Icon, PageHeader, Panel, Empty } from "../ui/components";

export default function Today() {
  const { state, now, today, me, run } = useDemo();
  if (!me) return null;
  const owner = can(me, "manage-billing");
  const visits = visitsOn(state, today);
  const running = me.fieldWorker ? openJobEntryFor(state.jobTime, me.id) : undefined;
  const loc = state.locations.find((l) => l.userId === me.id);
  const nowMs = Date.parse(now);
  const upcoming = visits.filter((v) => v.status === "scheduled" && localToMs(v.start!) + v.durationMin * 60_000 > nowMs);
  const currentJob: Job | undefined = running ? byId(state.jobs, running.jobId) : state.jobs.find((j) => j.status === "in-progress" && visits.some((v) => v.jobId === j.id)) ?? (upcoming[0] && byId(state.jobs, upcoming[0].jobId));
  // Nothing left today: bring the next scheduled appointment forward instead of an empty card.
  const later = !currentJob ? state.visits.filter((v) => v.status === "scheduled" && v.start && v.start.slice(0, 10) > today).sort((a, b) => a.start!.localeCompare(b.start!))[0] : undefined;
  const shownJob = currentJob ?? (later && byId(state.jobs, later.jobId));
  const currentVisit = currentJob ? visits.find((v) => v.jobId === currentJob.id) : later;
  const nextVisit = upcoming.find((v) => v.jobId !== currentJob?.id);

  return (
    <div className="stack">
      <PageHeader eyebrow={fmtDate(today, { weekday: true, long: true, year: true })} title="Today" sub={me.role === "field" ? "Your crew jobs, site details and time." : undefined} />
      {me.fieldWorker ? <ClockCard /> : <CrewStatus />}

      {loc?.pendingChoice && openShiftFor(state.shifts, me.id) && (
        <Callout tone="warn" title="Which job are you at?">
          <p>{loc.pendingChoice.reason}</p>
          <div className="row wrap" style={{ marginTop: 8 }}>
            {loc.pendingChoice.jobIds.map((id) => {
              const j = byId(state.jobs, id)!;
              return (
                <Button key={id} size="sm" variant="dark" icon={faLocationDot} onClick={() => run(A.chooseLocationJob, { userId: me.id, jobId: id }, { success: `Time now counts toward job #${j.number}` })}>
                  #{j.number} {byId(state.customers, j.customerId)?.name} — {byId(state.properties, j.propertyId)?.address.line1}
                </Button>
              );
            })}
          </div>
        </Callout>
      )}

      <div className={owner ? "grid-2" : "stack"}>
        <div className="stack">
          {shownJob ? (
            <JobCard job={shownJob} visit={currentVisit} label={running ? "You're at" : shownJob.status === "in-progress" ? "In progress" : later ? `No more today · next appointment ${relativeDay(later.start!.slice(0, 10), today).toLowerCase()}` : "Up next"} />
          ) : (
            <Panel><Empty title="Nothing on the schedule">Enjoy the quiet.</Empty></Panel>
          )}
          {nextVisit && <NextUp visit={nextVisit} />}
          <Panel title="Today's crew schedule" sub="One shared schedule for Jacob and Jordan" flush actions={<Button size="sm" variant="ghost" to="/schedule" iconRight={faArrowRight}>Schedule</Button>}>
            {visits.length === 0 && state.blocks.filter((b) => b.date === today).length === 0 ? (
              <Empty title="Nothing scheduled today" />
            ) : (
              <ul className="list">
                {visits.map((v) => {
                  const j = byId(state.jobs, v.jobId)!;
                  return (
                    <li key={v.id}>
                      <Link to={`/jobs/${j.id}`} className="list-item">
                        <span className={`kind-dot ${j.kind}`} />
                        <div className="grow">
                          <div className="list-title">{fmtRange(v.start!, v.durationMin)} · {byId(state.customers, j.customerId)?.name}</div>
                          <div className="list-sub">{j.title} — {byId(state.properties, j.propertyId)?.address.line1}</div>
                        </div>
                        <JobStatusChip state={state} job={j} today={today} />
                      </Link>
                    </li>
                  );
                })}
                {state.blocks.filter((b) => b.date === today).map((b) => (
                  <li key={b.id} className="list-item">
                    <span className="kind-dot block" />
                    <div className="grow">
                      <div className="list-title">{b.start ? `${b.start}–${b.end}` : "All day"} · Unavailable</div>
                      <div className="list-sub">{b.note}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        {owner && <OwnerQueues />}
      </div>
    </div>
  );
}

function JobCard({ job, visit, label }: { job: Job; visit?: Visit; label: string }) {
  const { state, run, today, me } = useDemo();
  const v = fieldJobView(state, job.id);
  const property = byId(state.properties, job.propertyId)!;
  const customer = byId(state.customers, job.customerId)!;
  const tile = (icon: IconDefinition, text: string, to: string) => (
    <Link to={to} className="action-tile">
      <Icon icon={icon} />
      {text}
    </Link>
  );
  return (
    <section className="job-card stack-sm" aria-label="Current job">
      <div className="row-between wrap">
        <span className="micro">{label}</span>
        <span className="row wrap"><KindChip kind={job.kind} /><JobStatusChip state={state} job={job} today={today} /></span>
      </div>
      <h3>{customer.name}</h3>
      <div className="muted">{visit?.start ? `${fmtRange(visit.start, visit.durationMin)} · ` : ""}#{job.number} {job.title}</div>
      <AddressBlock address={property.address} directions={false} />
      <div className="action-grid">
        <a className="action-tile" href={directionsUrl(property.address)} target="_blank" rel="noreferrer"><Icon icon={faDiamondTurnRight} />Directions</a>
        <a className="action-tile" href={`tel:${property.siteContact.phone.replace(/[^\d+]/g, "")}`}><Icon icon={faPhone} />Call {property.siteContact.name.split(" ")[0]}</a>
        {tile(faCamera, "Photos", `/jobs/${job.id}#photos`)}
        {tile(faBoxOpen, `Materials${job.materials.length ? ` (${job.materials.length})` : ""}`, `/jobs/${job.id}#materials`)}
      </div>
      <p>{job.description}</p>
      <TeamNotes property={property} extra={job.teamNote ? <p className="small" style={{ marginTop: 6 }}><strong>Job note:</strong> {job.teamNote}</p> : undefined} />
      {v?.depositBlocked && <Callout tone="warn" title="Deposit pending">This installation can't start until the deposit is confirmed paid.</Callout>}
      <div className="row wrap">
        {job.status === "open" && can(me, "work-jobs") && <Button variant="dark" size="lg" icon={faPlay} disabled={v?.depositBlocked} onClick={() => run(A.startJob, { jobId: job.id }, { success: "Job started" })}>Start job</Button>}
        {job.status === "in-progress" && <Button variant="ok" size="lg" icon={faCircleCheck} to={`/jobs/${job.id}#complete`}>Complete job</Button>}
        <Button size="lg" iconRight={faArrowRight} to={`/jobs/${job.id}`}>Open job</Button>
      </div>
    </section>
  );
}

function NextUp({ visit }: { visit: Visit }) {
  const { state } = useDemo();
  const job = byId(state.jobs, visit.jobId)!;
  const p = byId(state.properties, job.propertyId)!;
  return (
    <Link to={`/jobs/${job.id}`} className="panel queue-item">
      <span className={`kind-dot ${job.kind}`} />
      <div className="grow">
        <div className="micro">Next appointment</div>
        <div className="list-title">{fmtRange(visit.start!, visit.durationMin)} · {byId(state.customers, job.customerId)?.name}</div>
        <div className="list-sub">{job.title} — {p.address.line1}, {p.address.city}</div>
      </div>
      <Icon icon={faArrowRight} className="muted" />
    </Link>
  );
}

function CrewStatus() {
  const { state, now } = useDemo();
  return (
    <Panel title="Crew right now" sub={<>Simulated location · never shown as live when stale</>} flush>
      <ul className="list">
        {state.users.filter((u) => u.fieldWorker).map((u) => {
          const shift = openShiftFor(state.shifts, u.id);
          const run = openJobEntryFor(state.jobTime, u.id);
          const loc = state.locations.find((l) => l.userId === u.id);
          const f = freshness(loc?.last, now);
          const job = run && byId(state.jobs, run.jobId);
          return (
            <li key={u.id} className="list-item">
              <div className="grow">
                <div className="list-title">{u.name}</div>
                <div className="list-sub">{shift ? `Clocked in since ${fmtInstant(shift.startAt, { weekday: true })}` : "Clocked out"}{job ? ` · on job #${job.number} (${byId(state.customers, job.customerId)?.name})` : ""}</div>
              </div>
              {shift && (f.state === "live" ? <Chip tone="ok">Live · {fmtAgo(loc!.last!.at, now)}</Chip> : f.state === "stale" ? <Chip tone="warn">Stale · {fmtAgo(loc!.last!.at, now)}</Chip> : <Chip>No location</Chip>)}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function OwnerQueues() {
  const { state, today, me } = useDemo();
  const ready = readyToInvoice(state);
  const deposits = depositsAwaiting(state);
  const unsched = needsScheduling(state);
  const unread = me ? unreadConversations(state, me.id) : [];
  const reminders = pendingReminders(state, 5);
  const quotes = state.quotes.filter((q) => {
    const s = quoteState(q, today);
    const v = currentVersion(q);
    return s === "expired" || (s === "sent" && v.expiresOn && v.expiresOn <= addDays(today, state.settings.quotes.expiryReminderDays));
  });
  const overdue = openInvoices(state, today).filter((x) => x.summary.status === "overdue");
  const Q = ({ icon, title, count, children, to }: { icon: IconDefinition; title: string; count: number; children: React.ReactNode; to?: string }) =>
    count > 0 ? (
      <Panel title={<><Icon icon={icon} /> {title} <span className="badge">{count}</span></>} flush actions={to ? <Button size="sm" variant="ghost" to={to} iconRight={faArrowRight}>All</Button> : undefined}>
        {children}
      </Panel>
    ) : null;

  return (
    <div className="stack">
      <Q icon={faFileInvoiceDollar} title="Ready to invoice" count={ready.length} to="/billing">
        {ready.slice(0, 4).map((j) => {
          const inv = j.invoiceId ? byId(state.invoices, j.invoiceId) : undefined;
          return (
            <Link key={j.id} to={inv ? `/invoices/${inv.id}` : `/jobs/${j.id}`} className="queue-item">
              <div className="grow">
                <div className="list-title">{byId(state.customers, j.customerId)?.name}</div>
                <div className="list-sub">#{j.number} {j.title} · done {fmtInstant(j.completedAt)}</div>
              </div>
              {inv && <span className="num strong">{fmtMoney(computeTotals(inv.lineItems, inv.taxRatePct).totalCents)}</span>}
            </Link>
          );
        })}
      </Q>
      <Q icon={faHandHoldingDollar} title="Deposits awaiting payment" count={deposits.length}>
        {deposits.map(({ job, d }) => (
          <Link key={job.id} to={`/jobs/${job.id}`} className="queue-item">
            <div className="grow">
              <div className="list-title">{byId(state.customers, job.customerId)?.name}</div>
              <div className="list-sub">{job.title} · {fmtMoney(d.paid)} of {fmtMoney(d.required)} received</div>
            </div>
            <Chip tone="warn">Deposit pending</Chip>
          </Link>
        ))}
      </Q>
      <Q icon={faCalendarXmark} title="Needs scheduling" count={unsched.length} to="/schedule">
        {unsched.map((v) => {
          const j = byId(state.jobs, v.jobId)!;
          return (
            <Link key={v.id} to={`/jobs/${j.id}`} className="queue-item">
              <div className="grow">
                <div className="list-title">{byId(state.customers, j.customerId)?.name} · {j.title}</div>
                <div className="list-sub">{v.needsSchedulingReason}</div>
              </div>
            </Link>
          );
        })}
      </Q>
      <Q icon={faComments} title="Unread messages" count={unread.length} to="/messages">
        {unread.map((c) => (
          <Link key={c.id} to={`/messages/${c.id}`} className="queue-item">
            <span className="unread-dot" />
            <div className="grow">
              <div className="list-title">{byId(state.customers, c.customerId)?.name}</div>
              <div className="list-sub">{c.subject}</div>
            </div>
          </Link>
        ))}
      </Q>
      <Q icon={faFileSignature} title="Quotes expiring or expired" count={quotes.length} to="/billing/quotes">
        {quotes.map((q) => {
          const v = currentVersion(q);
          const expired = quoteState(q, today) === "expired";
          return (
            <Link key={q.id} to={`/quotes/${q.id}`} className="queue-item">
              <div className="grow">
                <div className="list-title">{byId(state.customers, q.customerId)?.name} · {q.number}</div>
                <div className="list-sub">{q.title}</div>
              </div>
              <Chip tone={expired ? "bad" : "warn"}>{expired ? `Expired ${fmtDate(v.expiresOn)}` : `Expires ${relativeDay(v.expiresOn!, today).toLowerCase()}`}</Chip>
            </Link>
          );
        })}
      </Q>
      <Q icon={faFileInvoiceDollar} title="Overdue invoices" count={overdue.length} to="/billing/invoices">
        {overdue.map(({ invoice, summary }) => (
          <Link key={invoice.id} to={`/invoices/${invoice.id}`} className="queue-item">
            <div className="grow">
              <div className="list-title">{byId(state.customers, invoice.customerId)?.name} · {invoice.number}</div>
              <div className="list-sub">Issued {fmtDate(invoice.issuedOn)}</div>
            </div>
            <span className="num strong">{fmtMoney(summary.balanceCents)}</span>
          </Link>
        ))}
      </Q>
      <Panel title={<><Icon icon={faBell} /> Upcoming reminders</>} sub="Simulated email & text" flush actions={<Button size="sm" variant="ghost" to="/notifications" iconRight={faArrowRight}>Log</Button>}>
        {reminders.length === 0 ? (
          <Empty title="Nothing queued" />
        ) : (
          reminders.map((r) => (
            <div key={r.id} className="queue-item">
              <div className="grow">
                <div className="list-title small">{REMINDER_KIND_LABEL[r.kind]}</div>
                <div className="list-sub">{fmtInstant(r.dueAt, { weekday: true })} · {r.recipients.map((x) => x.name).join(" & ")}</div>
              </div>
            </div>
          ))
        )}
      </Panel>
    </div>
  );
}
