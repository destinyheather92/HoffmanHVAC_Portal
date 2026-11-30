// Small pieces that show, on an invoice or payment, where it stands in QuickBooks and which
// Stripe transaction it was.

import { Link } from "react-router-dom";
import { faArrowUpRightFromSquare, faBook, faCreditCard } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import type { Payment } from "../domain/types";
import { qboRecordUrl, recordSyncStatus, stripePaymentUrl, type SyncPlan } from "../domain/accounting";
import { fmtMoney } from "../domain/money";
import { fmtInstant } from "../domain/time";
import { useIntegrations } from "../integrations/IntegrationsProvider";
import type { Tone } from "../data/selectors";
import { Chip, Icon } from "../ui/components";

const TONE: Record<ReturnType<typeof recordSyncStatus>["state"], Tone> = {
  synced: "ok",
  pending: "info",
  waiting: "info",
  attention: "bad",
  skipped: undefined,
  voided: undefined,
  "not-sent": undefined,
};

/** "QuickBooks · In QuickBooks #145 · synced 2:14 PM ↗" */
export function SyncBadge({ recordKey, plan, compact }: { recordKey: string; plan?: SyncPlan; compact?: boolean }) {
  const { state, now } = useDemo();
  const { qbo } = useIntegrations();
  const a = state.accounting;
  const s = recordSyncStatus(state, recordKey, now, plan);
  const url = qboRecordUrl(a, recordKey);
  const sim = a.environment === "simulated";
  const paused = qbo.mode === "paused" && (s.state === "pending" || s.state === "waiting");
  const off = !a.setup.enabled && (s.state === "pending" || s.state === "waiting");
  const text = s.state === "synced" || s.state === "voided" ? `${s.text} #${s.link!.remoteId}` : s.text;
  return (
    <span className="row wrap small" style={{ gap: 6 }} title={s.link ? `Last sent ${fmtInstant(s.link.syncedAt)}` : undefined}>
      <Chip tone={paused || off ? "warn" : TONE[s.state]}>
        <Icon icon={faBook} /> {compact ? "QB" : "QuickBooks"}{sim ? " (simulated)" : ""}
      </Chip>
      <span className={s.state === "attention" ? "" : "muted"}>
        {text}
        {paused ? " · sync paused" : off ? " · sync is off" : ""}
        {s.state === "synced" && !compact && s.link && <> · {fmtInstant(s.link.syncedAt)}</>}
      </span>
      {url && (
        <a className="link" href={url} target="_blank" rel="noreferrer">
          Open <Icon icon={faArrowUpRightFromSquare} />
        </a>
      )}
      {s.state === "attention" && (
        <Link className="link" to="/settings/integrations">
          Fix
        </Link>
      )}
    </span>
  );
}

/** Stripe (or simulated processor) details for an online payment. */
export function ProviderLine({ payment }: { payment: Payment }) {
  const pr = payment.provider;
  if (!pr) return null;
  const url = stripePaymentUrl(payment);
  const id = pr.paymentIntentId ?? pr.checkoutSessionId;
  return (
    <div className="small muted row wrap" style={{ gap: 6 }}>
      <Icon icon={faCreditCard} />
      <span>{pr.provider === "stripe" ? `Stripe${pr.livemode ? "" : " (test mode)"}` : "Simulated processor"}</span>
      {pr.methodLabel && <span>· {pr.methodLabel}</span>}
      {id && <span>· <code style={{ fontSize: "0.95em" }}>{id}</code></span>}
      {pr.feeCents !== undefined && <span>· fee {fmtMoney(pr.feeCents)}</span>}
      {url && (
        <a className="link" href={url} target="_blank" rel="noreferrer">
          View in Stripe <Icon icon={faArrowUpRightFromSquare} />
        </a>
      )}
      {pr.receiptUrl && (
        <a className="link" href={pr.receiptUrl} target="_blank" rel="noreferrer">
          Receipt
        </a>
      )}
    </div>
  );
}
