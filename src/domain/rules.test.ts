import { describe, expect, it } from "vitest";
import { addMonths, localToInstant, localToMs, toLocal, weekday } from "./time";
import { checkBooking, findConflicts, findNextSlot, maintenanceMinutes, needsOverride, type ScheduleContext } from "./scheduling";
import { agreementPrice, renewalAnchor, termEndDate, visitTargets } from "./agreements";
import { computeTotals, depositRequired, isQuoteExpired, quoteExpiry, summarizeInvoice, validateManualPayment } from "./billing";
import { pctOf, parseMoney } from "./money";
import * as TC from "./timeclock";
import { matchJob, freshness } from "./location";
import type { Invoice, LineItem, Payment, QuoteVersion, Visit } from "./types";
import { DEFAULT_SETTINGS } from "../data/defaults";

// ---------------------------------------------------------------------------
describe("calendar months and time zone", () => {
  it("adds calendar months with month-end handling (not 180 days)", () => {
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29"); // leap year
    expect(addMonths("2026-05-31", 6)).toBe("2026-11-30");
    expect(addMonths("2026-05-31", 12)).toBe("2027-05-31");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-18", 6)).toBe("2027-05-18");
    expect(addMonths("2026-12-15", 12)).toBe("2027-12-15");
  });

  it("converts New York wall-clock time across daylight saving changes", () => {
    expect(localToInstant("2026-11-18T09:00")).toBe("2026-11-18T14:00:00.000Z"); // EST
    expect(localToInstant("2026-07-01T09:00")).toBe("2026-07-01T13:00:00.000Z"); // EDT
    expect(toLocal("2027-03-14T07:30:00.000Z").dateTime).toBe("2027-03-14T03:30"); // just after spring-forward
    // "24 hours before" is real elapsed time: across a DST change the wall-clock hour shifts.
    expect(toLocal(localToMs("2026-11-02T09:00") - 24 * 3600_000).dateTime).toBe("2026-11-01T09:00"); // both EST
    expect(toLocal(localToMs("2026-11-01T09:00") - 24 * 3600_000).dateTime).toBe("2026-10-31T10:00"); // fall back
    expect(toLocal(localToMs("2027-03-14T09:00") - 24 * 3600_000).dateTime).toBe("2027-03-13T08:00"); // spring forward
  });
});

// ---------------------------------------------------------------------------
const rules = DEFAULT_SETTINGS.schedule;
const v = (id: string, start: string, durationMin: number, status: Visit["status"] = "scheduled"): Visit => ({ id, jobId: `j-${id}`, status, start, durationMin, notices: [], history: [] });
const ctx = (visits: Visit[] = [], extra: Partial<ScheduleContext> = {}): ScheduleContext => ({ rules, closedDates: [], visits, blocks: [], ...extra });

describe("scheduling", () => {
  it("reserves one hour per system", () => {
    expect(maintenanceMinutes(1)).toBe(60);
    expect(maintenanceMinutes(2)).toBe(120);
  });

  it("books the first opening of an empty working day at 9 AM", () => {
    expect(findNextSlot(ctx(), { from: "2026-11-18T09:00", durationMin: 120 })).toEqual({ ok: true, start: "2026-11-18T09:00" });
  });

  it("keeps a 30-minute gap after existing work", () => {
    const r = findNextSlot(ctx([v("a", "2026-11-18T09:00", 60)]), { from: "2026-11-18T09:00", durationMin: 120 });
    expect(r).toEqual({ ok: true, start: "2026-11-18T10:30" });
  });

  it("must finish by 3 PM; a full day moves to the next working day", () => {
    const full = [v("a", "2026-11-18T09:00", 60), v("b", "2026-11-18T10:30", 210)]; // ends 14:00 → next start 14:30, 2h would end 16:30
    expect(findNextSlot(ctx(full), { from: "2026-11-18T09:00", durationMin: 120 })).toEqual({ ok: true, start: "2026-11-19T09:00" });
  });

  it("skips weekends and closed dates", () => {
    expect(weekday("2026-11-21")).toBe(6);
    const closed = [{ id: "c", date: "2026-11-23", label: "Closed", sample: true }];
    expect(findNextSlot(ctx([], { closedDates: closed }), { from: "2026-11-21T09:00", durationMin: 60 })).toEqual({ ok: true, start: "2026-11-24T09:00" });
  });

  it("respects owner time blocks with the gap", () => {
    const blocks = [{ id: "b", date: "2026-11-18", start: "09:00", end: "11:00", note: "Supply house", createdBy: "u" }];
    expect(findNextSlot(ctx([], { blocks }), { from: "2026-11-18T09:00", durationMin: 60 })).toEqual({ ok: true, start: "2026-11-18T11:30" });
  });

  it("never splits a visit longer than the window; extended hours allow up to 5 PM manually", () => {
    const r = findNextSlot(ctx(), { from: "2026-11-18T09:00", durationMin: 420 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/never split/);
    expect(findNextSlot(ctx(), { from: "2026-11-18T09:00", durationMin: 480, extended: true })).toEqual({ ok: true, start: "2026-11-18T09:00" });
  });

  it("reports no slot when the search window is fully booked (never double-books)", () => {
    const visits: Visit[] = [];
    for (let d = 18; d <= 30; d++) visits.push(v(`x${d}`, `2026-11-${String(d).padStart(2, "0")}T09:00`, 360));
    const r = findNextSlot(ctx(visits), { from: "2026-11-18T09:00", durationMin: 60, searchDays: 12 });
    expect(r.ok).toBe(false);
  });

  it("starts no earlier than the requested time on the first day", () => {
    expect(findNextSlot(ctx(), { from: "2026-11-18T13:10", durationMin: 60 })).toEqual({ ok: true, start: "2026-11-18T13:15" });
    expect(findNextSlot(ctx(), { from: "2026-11-18T14:30", durationMin: 60 })).toEqual({ ok: true, start: "2026-11-19T09:00" });
  });

  it("flags manual bookings that break rules, and accepts extended hours only when chosen", () => {
    const c = ctx([v("a", "2026-11-18T10:00", 60)]);
    const overlap = checkBooking(c, { start: "2026-11-18T10:30", durationMin: 60 });
    expect(overlap.map((i) => i.code)).toContain("overlap");
    expect(needsOverride(overlap)).toBe(true);
    const gap = checkBooking(c, { start: "2026-11-18T11:15", durationMin: 60 });
    expect(gap.map((i) => i.code)).toContain("gap");
    const late = checkBooking(ctx(), { start: "2026-11-18T14:00", durationMin: 120 });
    expect(needsOverride(late)).toBe(true);
    const lateOk = checkBooking(ctx(), { start: "2026-11-18T14:00", durationMin: 120, extended: true });
    expect(lateOk.map((i) => i.level)).toEqual(["extended"]);
    expect(needsOverride(lateOk)).toBe(false);
    expect(needsOverride(checkBooking(ctx(), { start: "2026-11-21T09:00", durationMin: 60 }))).toBe(true); // Saturday
  });

  it("lists existing conflicts", () => {
    const c = ctx([v("a", "2026-11-19T10:00", 60), v("b", "2026-11-19T10:30", 60)]);
    expect(findConflicts(c, "2026-11-19", "2026-11-19")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
describe("maintenance agreements", () => {
  it("prices $260 per system per year", () => {
    expect(agreementPrice(2, 26000)).toBe(52000);
  });

  it("targets visits at +6 and +12 calendar months from the anchor", () => {
    expect(visitTargets("2026-08-31", [6, 12])).toEqual([
      { visitNumber: 1, targetDate: "2027-02-28" },
      { visitNumber: 2, targetDate: "2027-08-31" },
    ]);
    expect(termEndDate("2026-08-31")).toBe("2027-08-31");
  });

  it("isolates the (undecided) renewal anchor rule", () => {
    expect(renewalAnchor("2026-12-08", "2026-11-20", "proposed").anchor).toBe("2026-12-08"); // early → anniversary
    expect(renewalAnchor("2026-12-08", "2026-12-08", "proposed").anchor).toBe("2026-12-08"); // on time
    expect(renewalAnchor("2026-12-08", "2027-01-05", "proposed").anchor).toBe("2027-01-05"); // late → payment date
    expect(renewalAnchor("2026-12-08", "2027-01-05", "always-anniversary").anchor).toBe("2026-12-08");
    expect(renewalAnchor("2026-12-08", "2026-11-20", "always-payment-date").anchor).toBe("2026-11-20");
  });
});

// ---------------------------------------------------------------------------
const li = (unitPriceCents: number, quantity = 1, taxable = false, billable = true): LineItem => ({ id: Math.random().toString(36), description: "x", unit: "each", quantity, unitPriceCents, taxable, billable, source: "manual" });
const inv = (lines: LineItem[], patch: Partial<Invoice> = {}): Invoice => ({ id: "inv1", number: "INV-1", kind: "installation", customerId: "c", propertyId: "p", jobId: "job1", lineItems: lines, taxRatePct: 5, status: "sent", issuedOn: "2026-11-18", dueOn: "2026-11-18", note: "", createdAt: "", ...patch });
const pay = (amountCents: number, target: Payment["target"], patch: Partial<Payment> = {}): Payment => ({ id: Math.random().toString(36), customerId: "c", target, amountCents, method: "cash", receivedOn: "2026-11-18", source: "manual", recordedBy: "u-jacob", recordedAt: "2026-11-18T15:00:00.000Z", ...patch });

describe("billing math", () => {
  it("uses exact cents and applies the demo tax rate only to taxable billable lines", () => {
    const t = computeTotals([li(480000, 1, true), li(235000, 1, true), li(48000, 1, true), li(165000), li(1650, 2, true, false)], 5);
    expect(t.subtotalCents).toBe(928000);
    expect(t.taxCents).toBe(38150);
    expect(t.totalCents).toBe(966150);
    expect(t.includedCount).toBe(1);
    expect(pctOf(966150, 30)).toBe(289845);
    expect(parseMoney("1,234.5")).toBe(123450);
    expect(parseMoney("abc")).toBeNull();
  });

  it("computes percentage and dollar deposits, capped at the total", () => {
    expect(depositRequired({ type: "percent", percent: 30 }, 966150)).toBe(289845);
    expect(depositRequired({ type: "amount", amountCents: 150000 }, 614500)).toBe(150000);
    expect(depositRequired({ type: "amount", amountCents: 900000 }, 614500)).toBe(614500);
    expect(depositRequired({ type: "none" }, 1000)).toBe(0);
  });

  it("credits the deposit once and shows the remaining balance from the ledger", () => {
    const invoice = inv([li(490000, 1, true), li(100000)]);
    const payments = [pay(150000, { kind: "deposit", jobId: "job1", quoteId: "q" }), pay(200000, { kind: "invoice", invoiceId: "inv1" }), pay(999, { kind: "invoice", invoiceId: "inv1" }, { voided: { by: "u", at: "", reason: "typo" } }), pay(5000, { kind: "deposit", jobId: "other", quoteId: "q2" })];
    const s = summarizeInvoice(invoice, payments, "2026-11-18");
    expect(s.totalCents).toBe(614500);
    expect(s.depositCreditCents).toBe(150000);
    expect(s.paidCents).toBe(350000);
    expect(s.balanceCents).toBe(264500);
    expect(s.status).toBe("partial");
  });

  it("derives draft / sent / partial / paid / overdue", () => {
    const lines = [li(10000)];
    expect(summarizeInvoice(inv(lines, { status: "draft" }), [], "2026-11-18").status).toBe("draft");
    expect(summarizeInvoice(inv(lines), [], "2026-11-18").status).toBe("sent");
    expect(summarizeInvoice(inv(lines), [], "2026-11-19").status).toBe("overdue"); // due on receipt, no grace
    expect(summarizeInvoice(inv(lines), [], "2026-12-02", 14).status).toBe("sent"); // within the 14-day display grace
    expect(summarizeInvoice(inv(lines), [], "2026-12-03", 14).status).toBe("overdue");
    expect(summarizeInvoice(inv(lines), [pay(4000, { kind: "invoice", invoiceId: "inv1" })], "2026-11-18").status).toBe("partial");
    expect(summarizeInvoice(inv(lines), [pay(10000, { kind: "invoice", invoiceId: "inv1" })], "2026-11-25").status).toBe("paid");
  });

  it("requires a check number for checks and refuses overpayment or fake online entries", () => {
    expect(validateManualPayment({ amountCents: 1000, method: "check", receivedOn: "2026-11-18" }, 5000)).toContain("Check number is required for checks.");
    expect(validateManualPayment({ amountCents: 1000, method: "check", checkNumber: "1042", receivedOn: "2026-11-18" }, 5000)).toEqual([]);
    expect(validateManualPayment({ amountCents: 6000, method: "cash", receivedOn: "2026-11-18" }, 5000)).toContain("That's more than the amount still owed.");
    expect(validateManualPayment({ amountCents: 1000, method: "card", receivedOn: "2026-11-18" }, 5000).length).toBeGreaterThan(0);
  });

  it("keeps quotes valid through the 30th day, then expired (never silently extended)", () => {
    const issued = "2026-10-21";
    const v1: QuoteVersion = { version: 1, lineItems: [], deposit: { type: "none" }, taxRatePct: 5, notes: "", status: "sent", issuedOn: issued, expiresOn: quoteExpiry(issued, 30), createdAt: "", createdBy: "" };
    expect(v1.expiresOn).toBe("2026-11-20");
    expect(isQuoteExpired(v1, "2026-11-20")).toBe(false);
    expect(isQuoteExpired(v1, "2026-11-21")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe("time clock", () => {
  const at = (h: number, m = 0) => localToInstant(`2026-11-18T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);

  it("refuses a second open shift and keeps job timers from overlapping", () => {
    let shifts = TC.clockIn([], "jordan", at(7, 45), "s1");
    expect(() => TC.clockIn(shifts, "jordan", at(8), "s2")).toThrow(/Already clocked in/);
    let entries = TC.startJobTimer(shifts, [], { userId: "jordan", jobId: "A", at: at(9), source: "location", id: "e1" });
    entries = TC.startJobTimer(shifts, entries, { userId: "jordan", jobId: "B", at: at(11), source: "location", id: "e2" });
    expect(entries.find((e) => e.id === "e1")?.endAt).toBe(at(11));
    expect(entries.filter((e) => !e.endAt)).toHaveLength(1);
    // stopping job time doesn't clock out
    entries = TC.stopJobTimer(entries, "jordan", at(12));
    expect(TC.openShiftFor(shifts, "jordan")).toBeDefined();
    const out = TC.clockOut(shifts, entries, "jordan", at(16));
    shifts = out.shifts;
    expect(TC.openShiftFor(shifts, "jordan")).toBeUndefined();
    const week = TC.weekTotals(shifts, out.entries, "jordan", "2026-11-18", at(17));
    expect(week.workedMs).toBe((8 * 60 + 15) * 60_000);
    expect(week.jobMs).toBe(3 * 3600_000);
  });

  it("requires a reason for corrections and records who changed what", () => {
    const shifts = TC.clockIn([], "jacob", at(7, 40), "s1");
    expect(() => TC.correctShift(shifts, { shiftId: "s1", endAt: at(16, 30), by: "destiny", at: at(17), reason: " " })).toThrow(/reason/);
    const fixed = TC.correctShift(shifts, { shiftId: "s1", endAt: at(16, 30), by: "destiny", at: at(17), reason: "Forgot to clock out" });
    expect(fixed[0].endAt).toBe(at(16, 30));
    expect(fixed[0].edits[0]).toMatchObject({ by: "destiny", field: "end", reason: "Forgot to clock out" });
  });
});

describe("location matching", () => {
  const places = [
    { jobId: "freeman", geo: { lat: 34.0308, lng: -81.1012 } },
    { jobId: "holt", geo: { lat: 33.99195, lng: -81.09466 } },
    { jobId: "rental", geo: { lat: 33.9915, lng: -81.0952 } },
  ];
  it("matches a single nearby job, asks when two are next door or the fix is imprecise", () => {
    expect(matchJob({ at: "", lat: 34.03088, lng: -81.10126, accuracyM: 12 }, places)).toMatchObject({ kind: "match", jobId: "freeman" });
    expect(matchJob({ at: "", lat: 33.99203, lng: -81.09472, accuracyM: 12 }, places).kind).toBe("ambiguous");
    expect(matchJob({ at: "", lat: 34.0, lng: -81.1, accuracyM: 900 }, places).kind).toBe("ambiguous");
    expect(matchJob({ at: "", lat: 34.2, lng: -81.3, accuracyM: 10 }, places).kind).toBe("none");
  });
  it("never reports an old fix as live", () => {
    expect(freshness({ at: "2026-11-18T15:00:00.000Z", lat: 0, lng: 0, accuracyM: 5 }, "2026-11-18T15:03:00.000Z").state).toBe("live");
    expect(freshness({ at: "2026-11-18T15:00:00.000Z", lat: 0, lng: 0, accuracyM: 5 }, "2026-11-18T15:06:00.000Z").state).toBe("stale");
  });
});
