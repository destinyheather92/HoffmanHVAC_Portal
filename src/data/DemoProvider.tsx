// React wiring. Screens use `useDemo()` → { state, now, today, me, run }.
// `run(action, payload)` returns a promise on purpose: in production each action becomes an API call.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AppState } from "../domain/state";
import { byId } from "../domain/state";
import type { Customer, Instant, LocalDate, LocalDateTime, StaffUser } from "../domain/types";
import { localDateOf, toLocal } from "../domain/time";
import { AccessError } from "../domain/permissions";
import { runDueReminders } from "../domain/reminders";
import { ActionError } from "./actions/common";
import { carryAccountingAfterReset } from "./actions/accounting";
import { createStore, type DemoStore, type StorageStatus } from "./store";
import { businessNow, dispatch, type Action } from "./dispatch";
import { clearPhotoData } from "./photoStore";
import { useToast } from "../ui/Toast";

let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}${(++seq).toString(36)}`;

interface DemoValue {
  state: AppState;
  now: Instant;
  today: LocalDate;
  nowLocal: LocalDateTime;
  me?: StaffUser;
  portalCustomer?: Customer;
  storage: StorageStatus;
  /** The latest records, even mid-way through async work (before React re-renders). */
  getState: () => AppState;
  /** Resolves to the action's result (or `true` for actions without one), or undefined if it failed (an error toast is shown). */
  run: <P, R>(action: Action<P, R>, payload: P, opts?: { success?: string; sub?: string; quiet?: boolean }) => Promise<Done<R> | undefined>;
  runOrThrow: <P, R>(action: Action<P, R>, payload: P) => R;
  /**
   * For work the system does on its own (sync results, confirmations from Stripe). Throws on failure.
   * `keep: false` leaves an untouched demo "untouched", so it still regenerates around today.
   */
  runBackground: <P, R>(action: Action<P, R>, payload: P, opts?: { keep?: boolean }) => R;
  reset: () => Promise<void>;
}

export type Done<R> = [R] extends [undefined] ? true : R;

const Ctx = createContext<DemoValue | null>(null);

export function useDemo(): DemoValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDemo must be inside DemoProvider");
  return v;
}

export function errorMessage(e: unknown): { title: string; details?: string[] } {
  if (e instanceof ActionError) return { title: e.message, details: e.details };
  if (e instanceof AccessError) return { title: e.message };
  return { title: e instanceof Error ? e.message : "Something went wrong." };
}

export default function DemoProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [storage, setStorage] = useState<StorageStatus>({ ok: true });
  const storeRef = useRef<DemoStore | null>(null);
  if (!storeRef.current) storeRef.current = createStore({ onStatus: setStorage });
  const store = storeRef.current;
  const state = useSyncExternalStore(store.subscribe, store.getState);

  // Keep "now" moving so running timers and freshness labels stay current.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  // While the page is open, due reminders are sent (simulated). Nothing runs while it's closed.
  useEffect(() => {
    const s = store.getState();
    const r = runDueReminders(s, businessNow(s, Date.now()), newId);
    if (r.state !== s) store.setState(r.state, false);
    if (r.sent > 0) toast(`${r.sent} reminder${r.sent === 1 ? "" : "s"} sent (simulated)`, { sub: "See Demo controls → Notification log." });
  }, [tick, store, toast]);

  const runOrThrow = useCallback(<P, R>(action: Action<P, R>, payload: P): R => {
    const r = dispatch(store.getState(), action, payload, { realNowMs: Date.now(), id: newId });
    store.setState(r.state);
    return r.result as R;
  }, [store]);

  const runBackground = useCallback(<P, R>(action: Action<P, R>, payload: P, opts: { keep?: boolean } = {}): R => {
    const r = dispatch(store.getState(), action, payload, { realNowMs: Date.now(), id: newId });
    store.setState(r.state, opts.keep ?? true);
    return r.result as R;
  }, [store]);

  const run = useCallback(
    async <P, R>(action: Action<P, R>, payload: P, opts: { success?: string; sub?: string; quiet?: boolean } = {}): Promise<Done<R> | undefined> => {
      try {
        const result = runOrThrow(action, payload);
        if (opts.success) toast(opts.success, { sub: opts.sub });
        return (result === undefined ? true : result) as Done<R>;
      } catch (e) {
        const m = errorMessage(e);
        if (!opts.quiet) toast(m.title, { tone: "error", details: m.details });
        if (!(e instanceof ActionError) && !(e instanceof AccessError)) console.error(e);
        return undefined;
      }
    },
    [runOrThrow, toast]
  );

  const reset = useCallback(async () => {
    await clearPhotoData();
    const s = store.getState();
    const now = businessNow(s, Date.now());
    store.reset(carryAccountingAfterReset(s.accounting, { now, id: newId }));
  }, [store]);

  const value = useMemo<DemoValue>(() => {
    void tick;
    const now = businessNow(state, Date.now());
    return {
      state,
      now,
      today: localDateOf(now),
      nowLocal: toLocal(now).dateTime,
      me: state.session.kind === "staff" ? byId(state.users, state.session.userId) : undefined,
      portalCustomer: state.session.kind === "customer" ? byId(state.customers, state.session.customerId) : undefined,
      storage,
      getState: store.getState,
      run,
      runOrThrow,
      runBackground,
      reset,
    };
  }, [state, tick, storage, store, run, runOrThrow, runBackground, reset]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
