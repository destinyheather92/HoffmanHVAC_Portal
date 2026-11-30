// Test harness: the seeded demo at a fixed moment, driven through the same dispatcher the app uses.

import type { AppState } from "../domain/state";
import type { ID } from "../domain/types";
import { createSeed } from "./seed";
import { businessNow, dispatch, type Action } from "./dispatch";
import { advanceClock } from "./actions";
import { localDateOf } from "../domain/time";

export function harness(realIso = "2026-11-18T15:00:00.000Z") {
  const realNowMs = Date.parse(realIso);
  let state: AppState = createSeed(realNowMs);
  let n = 0;
  const id = (p: string) => `${p}-t${(++n).toString(36)}`;
  const h = {
    get state() {
      return state;
    },
    set state(s: AppState) {
      state = s;
    },
    now: () => businessNow(state, realNowMs),
    today: () => localDateOf(businessNow(state, realNowMs)),
    as(userId: ID) {
      state = { ...state, session: { kind: "staff", userId } };
      return h;
    },
    asCustomer(customerId: ID) {
      state = { ...state, session: { kind: "customer", customerId } };
      return h;
    },
    run<P, R>(action: Action<P, R>, payload: P): R {
      const r = dispatch(state, action, payload, { realNowMs, id });
      state = r.state;
      return r.result as R;
    },
    advance(ms: number) {
      state = dispatch(state, advanceClock, { ms }, { realNowMs, id }).state;
    },
    customer: (name: string) => {
      const c = state.customers.find((x) => x.name.includes(name));
      if (!c) throw new Error(`no customer ${name}`);
      return c;
    },
    jobsFor: (customerId: ID) => state.jobs.filter((j) => j.customerId === customerId),
  };
  return h;
}
