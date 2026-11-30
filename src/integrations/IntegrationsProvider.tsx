// Background integration work while the app is open:
// - asks the integration server what's connected (none → everything stays simulated),
// - sends new and changed records to QuickBooks automatically,
// - checks Stripe for checkouts that haven't come back yet (closed tab, slow payment),
// - fetches Stripe payouts so they can be recorded as bank transfers in QuickBooks.
//
// Records live in this browser for now, so this only runs while a page of the app is open.
// The production server runs the same sync on a schedule instead (NEXT_PHASE.md).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { planSync, SIMULATED_COMPANY } from "../domain/accounting";
import { api, fetchIntegrationStatus, type IntegrationStatus } from "./api";
import { eventFromStripeCheckout } from "./stripe";
import { runAccountingSync, serverTransport, simulatedTransport, type SyncRunResult } from "./quickbooks";

export type QboMode = "simulated" | "connected" | "paused";

interface IntegrationsValue {
  /** null = no integration server (static demo): everything is simulated. */
  status: IntegrationStatus | null;
  checked: boolean;
  refresh: () => Promise<IntegrationStatus | null>;
  stripeMode: "simulated" | "test" | "live";
  qbo: { mode: QboMode; reason?: string };
  syncing: boolean;
  syncNow: () => Promise<SyncRunResult | undefined>;
}

const Ctx = createContext<IntegrationsValue | null>(null);

export function useIntegrations(): IntegrationsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useIntegrations must be inside IntegrationsProvider");
  return v;
}

const STRIPE_CHECK_MS = 60_000;
const PAYOUT_CHECK_MS = 15 * 60_000;
const STATUS_CHECK_MS = 5 * 60_000;

export function IntegrationsProvider({ children }: { children: ReactNode }) {
  const { state, now, getState, runBackground } = useDemo();
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [checked, setChecked] = useState(false);
  const [syncing, setSyncing] = useState(false);
  /** Bumped after a run that did something, so a backlog larger than one run keeps going. */
  const [runs, setRuns] = useState(0);
  const running = useRef(false);

  const refresh = useCallback(async () => {
    const s = await fetchIntegrationStatus();
    setStatus(s);
    setChecked(true);
    return s;
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), STATUS_CHECK_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const a = state.accounting;
  const qbo = useMemo((): IntegrationsValue["qbo"] => {
    if (a.companyId === SIMULATED_COMPANY) return { mode: "simulated" };
    if (!checked) return { mode: "paused", reason: "Checking the QuickBooks connection…" };
    if (!status) return { mode: "paused", reason: "The integration server isn't running, so QuickBooks sync is paused." };
    if (!status.quickbooks.connected) return { mode: "paused", reason: "QuickBooks is disconnected, so sync is paused. Connect again to resume." };
    if (status.quickbooks.companyId !== a.companyId) return { mode: "paused", reason: `A different QuickBooks company (${status.quickbooks.companyName ?? status.quickbooks.companyId}) is connected. Choose which company to sync to.` };
    return { mode: "connected" };
  }, [a.companyId, checked, status]);

  const stripeMode: IntegrationsValue["stripeMode"] = status?.stripe.configured ? (status.stripe.livemode ? "live" : "test") : "simulated";

  const syncNow = useCallback(async (): Promise<SyncRunResult | undefined> => {
    if (running.current || qbo.mode === "paused") return undefined;
    const companyId = getState().accounting.companyId;
    const transport = qbo.mode === "simulated" ? simulatedTransport(getState) : serverTransport(companyId);
    running.current = true;
    setSyncing(true);
    let result: SyncRunResult | undefined;
    try {
      result = await runAccountingSync({
        getState,
        now: () => new Date(Date.now() + getState().clockOffsetMs).toISOString(),
        transport,
        // A simulated sync shouldn't stop an untouched demo from refreshing; real links must be kept.
        record: (action, payload) => runBackground(action, payload, { keep: qbo.mode !== "simulated" }),
      });
      return result;
    } finally {
      running.current = false;
      setSyncing(false);
      if (result && result.sent + result.failed > 0) setRuns((n) => n + 1);
    }
  }, [qbo.mode, getState, runBackground]);

  // Automatic sync: whenever there's something to send (re-checked as records change, as time
  // passes, and after each run that made progress).
  const pending = useMemo(() => planSync(state, now).ops.length, [state, now]);
  useEffect(() => {
    if (!a.setup.enabled || qbo.mode === "paused" || pending === 0) return;
    const t = setTimeout(() => void syncNow(), qbo.mode === "simulated" ? 300 : 1500);
    return () => clearTimeout(t);
  }, [pending, a.setup.enabled, qbo.mode, syncNow, state, runs]);

  // Stripe checkouts that haven't been confirmed yet (customer closed the tab, or a slow payment method).
  const stripeOn = !!status?.stripe.configured;
  useEffect(() => {
    if (!stripeOn) return;
    let stopped = false;
    const check = async () => {
      const cutoff = Date.now() - 48 * 3600_000;
      const open = getState().checkouts.filter((c) => c.provider?.name === "stripe" && (c.status === "open" || c.status === "pending") && Date.parse(c.createdAt) - getState().clockOffsetMs > cutoff);
      for (const c of open) {
        if (stopped) return;
        try {
          const r = await api.stripe.getCheckout(c.provider!.sessionId);
          const event = eventFromStripeCheckout(r, c.id, new Date().toISOString());
          if (event) runBackground(A.processPaymentEvent, { event });
        } catch {
          /* try again next round */
        }
      }
    };
    void check();
    const t = setInterval(() => void check(), STRIPE_CHECK_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [stripeOn, getState, runBackground]);

  // Stripe payouts → QuickBooks transfers (only when the accounts for them are set up).
  const payoutsWanted = stripeOn && qbo.mode === "connected" && a.setup.enabled && !!a.setup.accounts.stripeClearing && !!a.setup.accounts.payoutBank;
  const since = a.setup.startDate;
  useEffect(() => {
    if (!payoutsWanted) return;
    const fetchPayouts = async () => {
      try {
        const { payouts } = await api.stripe.payouts(since);
        if (payouts.length) runBackground(A.recordPayouts, { payouts });
      } catch {
        /* try again next round */
      }
    };
    void fetchPayouts();
    const t = setInterval(() => void fetchPayouts(), PAYOUT_CHECK_MS);
    return () => clearInterval(t);
  }, [payoutsWanted, since, runBackground]);

  const value = useMemo<IntegrationsValue>(() => ({ status, checked, refresh, stripeMode, qbo, syncing, syncNow }), [status, checked, refresh, stripeMode, qbo, syncing, syncNow]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
