// Demo persistence: records in this browser's localStorage, photos in IndexedDB (photoStore.ts).
// No server, no production database. Each browser has its own copy of the demo.
// Pattern adapted from the construction prototype's demo store (Capstone/client/src/demo/data/store.js).

import type { AppState } from "../domain/state";
import { createSeed, SEED_VERSION } from "./seed";
import { localDateOf } from "../domain/time";
import { simulatedAccounting } from "../domain/accounting";
import type { AccountingState } from "../domain/types";

export const STORAGE_KEY = "hoffman-hvac-demo";

interface Saved {
  v: number;
  dirty: boolean;
  state: AppState;
}

export type StorageStatus = { ok: true } | { ok: false; message: string };

/** Bring older saved demos forward instead of discarding the owner's changes. */
function migrate(parsed: Saved): Saved {
  if (parsed.v === 3 && parsed.state?.users) {
    // v4 added the accounting (QuickBooks) sync record.
    return { ...parsed, v: 4, state: { ...parsed.state, version: 4, accounting: simulatedAccounting() } };
  }
  return parsed;
}

function read(): { saved: Saved | null; error?: string } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { saved: null };
    const parsed = migrate(JSON.parse(raw) as Saved);
    if (parsed.v !== SEED_VERSION || !parsed.state?.users) return { saved: null, error: "Saved demo data was from an older version, so a fresh demo was created." };
    return { saved: parsed };
  } catch {
    return { saved: null, error: "This browser blocked or lost the saved demo data, so a fresh demo was created." };
  }
}

export function createStore(opts: { onStatus: (s: StorageStatus) => void }) {
  const { saved, error } = read();
  let dirty = saved?.dirty ?? false;
  const nowMs = Date.now();
  // An untouched demo is regenerated around today, so it never looks stale. Edited demos keep their data.
  let state: AppState = saved && (saved.dirty || localDateOf(saved.state.seededAt) === localDateOf(nowMs)) ? saved.state : createSeed(nowMs);
  if (error) opts.onStatus({ ok: false, message: error });
  const listeners = new Set<() => void>();
  let pending = false;

  const write = () => {
    pending = false;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: SEED_VERSION, dirty, state } satisfies Saved));
      opts.onStatus({ ok: true });
    } catch {
      opts.onStatus({ ok: false, message: "Couldn't save to this browser (storage full or blocked). Your latest change is visible now but will be lost on reload." });
    }
  };
  const persist = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(write);
  };
  window.addEventListener("pagehide", () => pending && write());
  persist();

  return {
    getState: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    setState(next: AppState, markDirty = true) {
      if (next === state) return;
      state = next;
      if (markDirty) dirty = true;
      persist();
      listeners.forEach((l) => l());
    },
    /** `accounting`: a connected QuickBooks company survives a reset (see carryAccountingAfterReset). */
    reset(accounting?: AccountingState) {
      state = createSeed(Date.now());
      if (accounting) state = { ...state, accounting };
      dirty = !!accounting && accounting.companyId !== state.accounting.companyId;
      persist();
      listeners.forEach((l) => l());
    },
  };
}

export type DemoStore = ReturnType<typeof createStore>;
