import { Fragment, useState } from "react";
import { faBell } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { fmtInstant } from "../domain/time";
import { REMINDER_KIND_LABEL } from "../domain/reminders";
import { SimulatedMessage } from "../components/SimulatedDelivery";
import { Button, Chip, Empty, PageHeader, Panel, Segmented, SimTag } from "../ui/components";
import { useToast } from "../ui/Toast";

export default function NotificationLog() {
  const { state, run } = useDemo();
  const toast = useToast();
  const [view, setView] = useState<"deliveries" | "queue">("deliveries");
  const [filter, setFilter] = useState<"all" | "pending" | "sent" | "canceled" | "skipped">("all");
  const [open, setOpen] = useState<string | null>(null);
  const reminders = [...state.reminders].sort((a, b) => b.dueAt.localeCompare(a.dueAt)).filter((r) => filter === "all" || r.status === filter);
  const deliveries = state.notifications.slice(0, 200);

  return (
    <div className="stack">
      <PageHeader
        title="Notification log"
        sub={<span className="row wrap"><SimTag>Demo tool</SimTag> Every email, text and inbox notice the app would send. Nothing leaves this browser.</span>}
        actions={<Button variant="dark" icon={faBell} onClick={async () => { const r = await run(A.runReminders, {}); toast(r?.sent ? `${r.sent} reminder(s) sent (simulated)` : "No reminders due right now."); }}>Run due reminders</Button>}
      />
      <Segmented label="View" value={view} onChange={setView} options={[{ value: "deliveries", label: "Deliveries", count: state.notifications.length }, { value: "queue", label: "Reminder queue", count: state.reminders.length }]} />
      {view === "deliveries" ? (
        <Panel flush sub="One row per recipient per channel">
          {deliveries.length === 0 ? (
            <Empty title="Nothing yet" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>When</th><th>Channel</th><th>To</th><th>What</th><th>Status</th></tr></thead>
                <tbody>
                  {deliveries.map((n) => (
                    <Fragment key={n.id}>
                      <tr className="clickable" onClick={() => setOpen(open === n.id ? null : n.id)}>
                        <td className="nowrap">{fmtInstant(n.at, { weekday: true })}</td>
                        <td>{n.channel === "sms" ? "Text" : n.channel === "email" ? "Email" : "App inbox"}</td>
                        <td>{n.to.name}<div className="muted small">{n.to.address}</div></td>
                        <td>{n.subject}<div className="muted small">{n.kind.replace(/-/g, " ")}{n.attachment ? ` · ${n.attachment.name} attached` : ""}</div></td>
                        <td><Chip tone="info">Simulated</Chip></td>
                      </tr>
                      {open === n.id && (
                        <tr>
                          <td colSpan={5}><SimulatedMessage n={n} /></td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : (
        <>
          <Segmented label="Status" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "pending", label: "Pending" }, { value: "sent", label: "Sent" }, { value: "canceled", label: "Canceled" }, { value: "skipped", label: "Skipped" }]} />
          <Panel flush sub="Pending reminders are canceled automatically when an appointment is rescheduled/canceled, a quote is approved or reissued, or a term is renewed.">
            {reminders.length === 0 ? (
              <Empty title="None" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Due</th><th>Reminder</th><th>Recipients</th><th>Status</th></tr></thead>
                  <tbody>
                    {reminders.map((r) => (
                      <tr key={r.id}>
                        <td className="nowrap">{fmtInstant(r.dueAt, { weekday: true, year: true })}</td>
                        <td><div className="strong">{REMINDER_KIND_LABEL[r.kind]}</div><div className="small">{r.subject}</div><div className="muted small pre">{r.body}</div></td>
                        <td>{r.recipients.map((x) => x.name).join(", ")}</td>
                        <td><Chip tone={r.status === "sent" ? "ok" : r.status === "pending" ? "info" : r.status === "canceled" ? "warn" : undefined}>{r.status}</Chip>{r.reason && <div className="muted small" style={{ marginTop: 4 }}>{r.reason}</div>}{r.resolvedAt && r.status !== "pending" && <div className="muted small">{fmtInstant(r.resolvedAt)}</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
      <p className="muted small">A browser demo only runs reminders while it's open. Production uses a server scheduler and real email/SMS providers; delivery status would come from those providers.</p>
    </div>
  );
}
