// The demo data is generated around the day it's opened. Check the designed story holds on
// different days and times (weekday morning/afternoon, weekend, holiday, year end).

import { describe, expect, it } from "vitest";
import { createSeed } from "./seed";
import { agreementSummary, depositsAwaiting, needsScheduling, readyToInvoice, conflictsBetween, primaryVisit } from "./selectors";
import { currentVersion, isQuoteExpired, summarizeInvoice } from "../domain/billing";
import { addDays, localDateOf } from "../domain/time";
import { syncReminders } from "../domain/reminders";

const MOMENTS = [
  "2026-11-18T15:00:00.000Z", // Wed 10 AM ET
  "2026-11-18T20:30:00.000Z", // Wed 3:30 PM ET
  "2026-11-21T17:00:00.000Z", // Saturday
  "2026-11-26T15:00:00.000Z", // Thanksgiving (sample closure)
  "2026-12-31T22:00:00.000Z", // Dec 31 evening
  "2027-03-15T13:00:00.000Z", // Monday 9 AM, just after DST
];

describe.each(MOMENTS)("seed generated at %s", (iso) => {
  const s = createSeed(Date.parse(iso));
  const today = localDateOf(iso);
  const name = (n: string) => s.customers.find((c) => c.name.includes(n))!;

  it("has the required demo situations", () => {
    expect(s.customers.length).toBeGreaterThanOrEqual(9);
    expect(s.properties.filter((p) => p.customerId === name("Ellison").id)).toHaveLength(2);
    expect(readyToInvoice(s).length).toBeGreaterThanOrEqual(1);
    expect(depositsAwaiting(s).length).toBeGreaterThanOrEqual(1);
    expect(conflictsBetween(s, today, addDays(today, 30)).length).toBeGreaterThanOrEqual(1);
    expect(needsScheduling(s).some((v) => v.needsSchedulingReason?.includes("never split"))).toBe(true);
    expect(s.closedDates.some((c) => c.sample && c.date >= today)).toBe(true);
    // An expiring quote and an expired one.
    const states = s.quotes.map((q) => currentVersion(q)).filter((v) => v.status === "sent");
    expect(states.some((v) => !isQuoteExpired(v, today) && v.expiresOn! <= addDays(today, 3))).toBe(true);
    expect(states.some((v) => isQuoteExpired(v, today))).toBe(true);
    // Partially paid installation invoice.
    const br = s.invoices.find((i) => i.customerId === name("Bradley").id)!;
    expect(summarizeInvoice(br, s.payments, today).paidCents).toBeGreaterThan(0);
    expect(summarizeInvoice(br, s.payments, today).balanceCents).toBeGreaterThan(0);
  });

  it("has paid/unpaid agreements with the right visits", () => {
    const sum = (n: string) => agreementSummary(s, s.agreements.find((a) => a.customerId === name(n).id)!, today);
    const ell = sum("Ellison");
    expect(ell.term?.systemIds).toHaveLength(2);
    expect(ell.visits).toHaveLength(2);
    expect(ell.visits.every((v) => v.visit?.durationMin === 120)).toBe(true);
    const sand = sum("Sandpiper");
    expect(sand.status).toBe("awaiting-payment");
    expect(sand.visits).toHaveLength(0);
    const por = sum("Porter");
    const finalVisit = por.visits.find((v) => v.job.agreement!.visitNumber === 2)!.visit!;
    expect(finalVisit.start!.slice(0, 10) > por.term!.endDate!).toBe(true);
  });

  it("puts field jobs on today or the next workday, and its reminder queue is consistent", () => {
    const freeman = s.jobs.find((j) => j.customerId === name("Freeman").id)!;
    const v = primaryVisit(s, freeman.id)!;
    expect(v.status).toBe("scheduled");
    expect(v.start!.slice(0, 10) >= today).toBe(true);
    // Re-syncing right away changes nothing (no duplicate reminders).
    expect(syncReminders(s, iso, (p) => `${p}-x`)).toBe(s);
    expect(new Set(s.reminders.map((r) => r.key)).size).toBe(s.reminders.length);
  });
});
