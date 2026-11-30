// Fictional demo data, generated around the day the demo is opened.
//
// Built by running the real actions at past times (as the right person), so the seeded records
// obey the same rules as anything you do in the demo. Every customer, address, phone number and
// email here is invented. No real Jobber data is used.

import type { AppState } from "../domain/state";
import type { ClosedDate, ID, Instant, LocalDate, LocalDateTime, Photo, Shift, JobTimeEntry } from "../domain/types";
import { addDays, addMonths, daysInMonth, endOfMonth, localDateOf, localToMs, makeDate, parseDate, toLocal, weekday } from "../domain/time";
import { runDueReminders } from "../domain/reminders";
import { simulatedAccounting } from "../domain/accounting";
import { CATALOG, DEFAULT_SETTINGS, STAFF } from "./defaults";
import * as A from "./actions";
import type { Action } from "./dispatch";
import { isOutput } from "./dispatch";

export const SEED_VERSION = 4;

function emptyState(realNowMs: number, closedDates: ClosedDate[]): AppState {
  return {
    version: SEED_VERSION,
    seededAt: new Date(realNowMs).toISOString(),
    clockOffsetMs: 0,
    session: { kind: "staff", userId: "u-destiny" },
    settings: DEFAULT_SETTINGS,
    closedDates,
    blocks: [],
    users: STAFF,
    customers: [],
    properties: [],
    systems: [],
    catalog: CATALOG,
    jobs: [],
    visits: [],
    quotes: [],
    invoices: [],
    payments: [],
    checkouts: [],
    processedEventIds: [],
    agreements: [],
    terms: [],
    photos: [],
    shifts: [],
    jobTime: [],
    locations: [],
    conversations: [],
    messages: [],
    reminders: [],
    notifications: [],
    activity: [],
    accounting: simulatedAccounting(),
    counters: { job: 1040, invoice: 2100, quote: 310, agreement: 1000 },
  };
}

// ---------------------------------------------------------------------------
// Sample closed dates (Hoffman's real holiday policy hasn't been supplied)
// ---------------------------------------------------------------------------
function nthWeekday(y: number, m: number, wd: number, n: number): LocalDate {
  const first = makeDate(y, m, 1);
  const offset = (wd - weekday(first) + 7) % 7;
  return addDays(first, offset + (n - 1) * 7);
}
function lastWeekday(y: number, m: number, wd: number): LocalDate {
  const last = makeDate(y, m, daysInMonth(y, m));
  return addDays(last, -((weekday(last) - wd + 7) % 7));
}

export function sampleHolidays(from: LocalDate, to: LocalDate): { date: LocalDate; label: string }[] {
  const out: { date: LocalDate; label: string }[] = [];
  const y0 = parseDate(from).y;
  for (const y of [y0, y0 + 1, y0 + 2]) {
    const thanks = nthWeekday(y, 11, 4, 4);
    out.push(
      { date: makeDate(y, 1, 1), label: "New Year's Day" },
      { date: lastWeekday(y, 5, 1), label: "Memorial Day" },
      { date: makeDate(y, 7, 4), label: "Independence Day" },
      { date: nthWeekday(y, 9, 1, 1), label: "Labor Day" },
      { date: thanks, label: "Thanksgiving" },
      { date: addDays(thanks, 1), label: "Day after Thanksgiving" },
      { date: makeDate(y, 12, 24), label: "Christmas Eve" },
      { date: makeDate(y, 12, 25), label: "Christmas Day" }
    );
  }
  return out.filter((h) => h.date >= from && h.date <= to).sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------
// Seed runner: executes actions as a given person at a given time
// ---------------------------------------------------------------------------
class Runner {
  state: AppState;
  nowMs = 0;
  private n = 0;
  constructor(state: AppState) {
    this.state = state;
  }
  id = (p: string) => `${p}-s${(++this.n).toString(36)}`;
  get now(): Instant {
    return new Date(this.nowMs).toISOString();
  }
  at(dt: LocalDateTime) {
    this.nowMs = localToMs(dt);
    return this;
  }
  as(userId: ID) {
    this.state = { ...this.state, session: { kind: "staff", userId } };
    return this;
  }
  asCustomer(customerId: ID) {
    this.state = { ...this.state, session: { kind: "customer", customerId } };
    return this;
  }
  run<P, R>(action: Action<P, R>, payload: P): R {
    const out = action(this.state, payload, { now: this.now, id: this.id });
    this.state = isOutput(out) ? out.state : out;
    return (isOutput(out) ? out.result : undefined) as R;
  }
  patch(fn: (s: AppState) => AppState) {
    this.state = fn(this.state);
  }
}

const addr = (line1: string, city: string, zip: string) => ({ line1, city, state: "SC", zip });

export function createSeed(realNowMs: number): AppState {
  const T = localDateOf(realNowMs);

  // Agreement anchors chosen so the demo shows month-end handling and a renewal coming due.
  let ellisonAnchor = endOfMonth(addMonths(T, -6));
  for (const k of [6, 5, 7]) {
    const d = endOfMonth(addMonths(T, -k));
    if (parseDate(d).day === 31 && addMonths(d, 6) > T) {
      ellisonAnchor = d;
      break;
    }
  }
  const porterAnchor = addDays(addMonths(T, -12), 20);
  const porterEnd = addMonths(porterAnchor, 12);

  const holidays = sampleHolidays(addDays(T, -40), addDays(T, 420));
  const closed: ClosedDate[] = holidays.map((h, i) => ({ id: `cls-h${i}`, date: h.date, label: `Sample: ${h.label}`, sample: true }));
  const isClosed = (d: LocalDate) => closed.some((c) => c.date === d);
  const isWork = (d: LocalDate) => weekday(d) >= 1 && weekday(d) <= 5;
  // The "unavailable date": a sample closure on the Porter anniversary (pushes their final visit past it).
  const trainingDay = isWork(porterEnd) && !isClosed(porterEnd) ? porterEnd : (() => {
    let d = addDays(T, 6);
    while (!isWork(d) || isClosed(d)) d = addDays(d, 1);
    return d;
  })();
  closed.push({ id: "cls-training", date: trainingDay, label: "Sample closure: equipment training day", sample: true });
  closed.sort((a, b) => a.date.localeCompare(b.date));

  const open = (d: LocalDate) => isWork(d) && !closed.some((c) => c.date === d);
  const nextOpen = (d: LocalDate, inclusive = true) => {
    let x = inclusive ? d : addDays(d, 1);
    while (!open(x)) x = addDays(x, 1);
    return x;
  };
  const prevOpen = (d: LocalDate) => {
    let x = addDays(d, -1);
    while (!open(x)) x = addDays(x, -1);
    return x;
  };
  const P1 = prevOpen(T);
  const P2 = prevOpen(P1);
  const P3 = prevOpen(P2);

  const r = new Runner(emptyState(realNowMs, closed));
  const DESTINY = "u-destiny";
  const JACOB = "u-jacob";
  const JORDAN = "u-jordan";

  const photo = (p: Omit<Photo, "id" | "width" | "height" | "bytes" | "uploadedAt"> & { at: LocalDateTime }) => {
    const { at, ...rest } = p;
    r.patch((s) => ({ ...s, photos: [...s.photos, { ...rest, id: r.id("ph"), width: 1200, height: 900, bytes: 0, uploadedAt: new Date(localToMs(at)).toISOString() }] }));
  };

  // -------------------------------------------------------------------------
  // Customers (all fictional)
  // -------------------------------------------------------------------------
  r.at(`${addDays(ellisonAnchor, -40)}T10:00`).as(DESTINY);
  const ellison = r.run(A.createCustomer, {
    name: "Margaret Ellison",
    kind: "residential",
    billing: { contactName: "Margaret Ellison", email: "margaret.ellison@example.com", phone: "(803) 555-0142", address: addr("412 Laurel Hollow Rd", "Lexington", "29072") },
    properties: [
      {
        label: "Home",
        address: addr("412 Laurel Hollow Rd", "Lexington", "29072"),
        geo: { lat: 33.9821, lng: -81.2264 },
        siteContact: { name: "Margaret Ellison", phone: "(803) 555-0142" },
        team: { gateCode: "#4412", pets: "Golden retriever (Biscuit), friendly — keep side gate latched", access: "Side gate on the left. Attic access is in the upstairs hall closet." },
        systems: [
          { name: "Upstairs heat pump", type: "Heat pump", brand: "Trane", model: "4TWR6036", serial: "TR19D4K221", installDate: "2019-04-12", warrantyStart: "2019-04-12", warrantyEnd: "2029-04-12", warrantyNotes: "Registered parts limited warranty — copy of registration on file." },
          { name: "Downstairs gas furnace", type: "Gas furnace", brand: "Carrier", model: "59SC5A080", serial: "CA16Q0098", installDate: "2016-10-03", warrantyNotes: "Warranty terms not on file." },
        ],
      },
      {
        label: "Rental — Brookfield Ct",
        address: addr("88 Brookfield Ct", "West Columbia", "29169"),
        geo: { lat: 33.9915, lng: -81.0952 },
        siteContact: { name: "Alan Reyes (tenant)", phone: "(803) 555-0147" },
        team: { access: "Tenant works nights. Text 30 minutes before arriving.", notes: "Breaker panel in garage." },
        systems: [
          { name: "Heat pump", type: "Heat pump", brand: "Goodman", model: "GSZH503010", serial: "GM21A77310", installDate: "2021-06-21" },
          { name: "Air handler", type: "Air handler", brand: "Goodman", model: "AMST30BU13", serial: "GM21A77311", installDate: "2021-06-21" },
        ],
      },
    ],
  });
  const [ellHome, ellRental] = ellison.propertyIds;
  const [ellHomeSys, ellRentalSys] = ellison.systemIds;

  r.at(`${addDays(porterAnchor, -5)}T10:00`);
  const porter = r.run(A.createCustomer, {
    name: "Dennis & Kay Porter",
    kind: "residential",
    billing: { contactName: "Kay Porter", email: "kporter@example.com", phone: "(803) 555-0168", address: addr("740 Harbor Point Dr", "Lexington", "29072") },
    properties: [{ label: "Home", address: addr("740 Harbor Point Dr", "Lexington", "29072"), geo: { lat: 34.0262, lng: -81.2418 }, siteContact: { name: "Kay Porter", phone: "(803) 555-0168" }, team: { access: "Unit is behind the boat shed." }, systems: [{ name: "Heat pump", type: "Heat pump", brand: "Lennox", model: "EL16XP1-036", serial: "LX5817H0201", installDate: "2017-05-02", warrantyNotes: "Original installer unknown; warranty not verified." }] }],
  });

  r.at(`${addDays(T, -60)}T10:00`);
  const bradley = r.run(A.createCustomer, {
    name: "Tom Bradley",
    kind: "residential",
    billing: { contactName: "Tom Bradley", email: "tom.bradley@example.com", phone: "(803) 555-0119", address: addr("15 Millbrook Rd", "Blythewood", "29016") },
    properties: [{ label: "Home", address: addr("15 Millbrook Rd", "Blythewood", "29016"), geo: { lat: 34.2143, lng: -80.9737 }, siteContact: { name: "Tom Bradley", phone: "(803) 555-0119" }, team: { pets: "Two cats — keep sunroom door closed." }, systems: [{ name: "Central heat pump", type: "Heat pump", brand: "Rheem", model: "RP1436", serial: "RH14J55012", installDate: "2014-08-19" }] }],
  });

  r.at(`${addDays(T, -35)}T10:00`);
  const mendez = r.run(A.createCustomer, {
    name: "Gloria Mendez",
    kind: "residential",
    billing: { contactName: "Gloria Mendez", email: "gloria.mendez@example.com", phone: "(803) 555-0133", address: addr("2208 Rosewood Ln", "Columbia", "29205") },
    properties: [{ label: "Home", address: addr("2208 Rosewood Ln", "Columbia", "29205"), geo: { lat: 33.9876, lng: -81.0109 }, siteContact: { name: "Gloria Mendez", phone: "(803) 555-0133" }, team: {}, systems: [{ name: "Central AC", type: "Air conditioner", brand: "Carrier", model: "24ACC636", serial: "CA18E30551", installDate: "2018-05-14" }, { name: "Gas furnace", type: "Gas furnace", brand: "Carrier", model: "59TP6B080", serial: "CA18E30552", installDate: "2018-05-14" }] }],
  });

  r.at(`${addDays(T, -30)}T10:00`);
  const whitaker = r.run(A.createCustomer, {
    name: "Ray & Lena Whitaker",
    kind: "residential",
    billing: { contactName: "Lena Whitaker", email: "lena.whitaker@example.com", phone: "(803) 555-0175", address: addr("61 Oak Shadow Ln", "Chapin", "29036") },
    properties: [{ label: "Home", address: addr("61 Oak Shadow Ln", "Chapin", "29036"), geo: { lat: 34.1702, lng: -81.3393 }, siteContact: { name: "Ray Whitaker", phone: "(803) 555-0176" }, team: { gateCode: "Gate: 1961", pets: "Indoor dog — crate during install" }, systems: [{ name: "Heat pump (original)", type: "Heat pump", brand: "Trane", model: "TWR036C", serial: "TR05K11872", installDate: "2005-03-30", warrantyNotes: "Out of warranty." }, { name: "Air handler (original)", type: "Air handler", brand: "Trane", model: "TWE036", serial: "TR05K11873", installDate: "2005-03-30" }] }],
  });

  r.at(`${addDays(T, -25)}T10:00`);
  const holt = r.run(A.createCustomer, {
    name: "Sharon Holt",
    kind: "residential",
    billing: { contactName: "Sharon Holt", email: "sharon.holt@example.com", phone: "(803) 555-0124", address: addr("92 Brookfield Ct", "West Columbia", "29169") },
    properties: [{ label: "Home", address: addr("92 Brookfield Ct", "West Columbia", "29169"), geo: { lat: 33.99195, lng: -81.09466 }, siteContact: { name: "Sharon Holt", phone: "(803) 555-0124" }, team: { access: "Next door to the Ellison rental (88)." }, systems: [{ name: "Heat pump", type: "Heat pump", brand: "Carrier", model: "25HCB636", serial: "CA20F12907", installDate: "2020-09-09" }] }],
  });

  r.at(`${addDays(T, -20)}T10:00`);
  const sandpiper = r.run(A.createCustomer, {
    name: "Sandpiper Family Dental",
    kind: "commercial",
    billing: { contactName: "Monique Gaines (office manager)", email: "office@sandpiper-dental.example", phone: "(803) 555-0190", address: addr("820 Kingfisher Pkwy", "Irmo", "29063") },
    properties: [{ label: "Office", address: addr("820 Kingfisher Pkwy", "Irmo", "29063"), geo: { lat: 34.0857, lng: -81.1832 }, siteContact: { name: "Monique Gaines", phone: "(803) 555-0190" }, team: { access: "Roof hatch key at front desk. Roof access only before 8:30 AM or 12–1 PM, or with office approval." }, systems: [1, 2, 3].map((n) => ({ name: `Rooftop unit #${n}`, type: "Rooftop unit" as const, brand: "York", model: "ZF060", serial: `YK15R00${n}4${n}`, installDate: "2015-04-20" })) }],
  });

  r.at(`${addDays(T, -12)}T10:00`);
  const castillo = r.run(A.createCustomer, {
    name: "Evan Castillo",
    kind: "residential",
    billing: { contactName: "Evan Castillo", email: "evan.castillo@example.com", phone: "(803) 555-0159", address: addr("9 Pine Knoll Ct", "Lexington", "29073") },
    properties: [{ label: "Home", address: addr("9 Pine Knoll Ct", "Lexington", "29073"), geo: { lat: 33.9405, lng: -81.2011 }, siteContact: { name: "Evan Castillo", phone: "(803) 555-0159" }, team: {}, systems: [{ name: "Heat pump", type: "Heat pump", brand: "Daikin", model: "DZ14SA0361", serial: "DK19M40287", installDate: "2019-07-01" }] }],
  });

  r.at(`${addDays(T, -8)}T10:00`);
  const natarajan = r.run(A.createCustomer, {
    name: "Priya Natarajan",
    kind: "residential",
    billing: { contactName: "Priya Natarajan", email: "priya.n@example.com", phone: "(803) 555-0111", address: addr("3305 Wren Hollow Ct", "Irmo", "29063") },
    properties: [{ label: "Home", address: addr("3305 Wren Hollow Ct", "Irmo", "29063"), geo: { lat: 34.0959, lng: -81.2067 }, siteContact: { name: "Priya Natarajan", phone: "(803) 555-0111" }, team: { gateCode: "Garage code 3305" }, systems: [{ name: "Heat pump", type: "Heat pump", brand: "Rheem", model: "RP1636", serial: "RH17L20831", installDate: "2017-03-22" }] }],
  });

  r.at(`${addDays(T, -6)}T10:00`);
  const freeman = r.run(A.createCustomer, {
    name: "Lucas Freeman",
    kind: "residential",
    billing: { contactName: "Lucas Freeman", email: "lucas.freeman@example.com", phone: "(803) 555-0186", address: addr("1207 Sandhurst Dr", "Columbia", "29210") },
    properties: [{ label: "Home", address: addr("1207 Sandhurst Dr", "Columbia", "29210"), geo: { lat: 34.0308, lng: -81.1012 }, siteContact: { name: "Lucas Freeman", phone: "(803) 555-0186" }, team: { pets: "Small dog in back yard", access: "Furnace in crawlspace; entry on the right side of the house." }, systems: [{ name: "Gas furnace", type: "Gas furnace", brand: "Rheem", model: "R96VA0702317", serial: "RH12B33120", installDate: "2012-11-05" }, { name: "Central AC", type: "Air conditioner", brand: "Rheem", model: "RA1436AJ1", serial: "RH12B33121", installDate: "2012-11-05" }] }],
  });

  // -------------------------------------------------------------------------
  // Agreements
  // -------------------------------------------------------------------------
  // Ellison: two systems, $520, paid on a month-end date. Visit 2 lands on a closed holiday and moves.
  r.at(`${ellisonAnchor}T10:00`).as(DESTINY);
  const ellAgr = r.run(A.createAgreement, { customerId: ellison.customerId, propertyId: ellHome, systemIds: ellHomeSys });
  r.at(`${ellisonAnchor}T10:05`);
  r.run(A.recordPayment, { target: { kind: "invoice", invoiceId: ellAgr.invoiceId }, amountCents: 52000, method: "venmo", receivedOn: ellisonAnchor, reference: "Venmo from M. Ellison · memo INV" });

  // Porter: one system, renewal due soon. Visit 1 done; final visit moved past the anniversary (closure).
  r.at(`${porterAnchor}T10:00`);
  const porAgr = r.run(A.createAgreement, { customerId: porter.customerId, propertyId: porter.propertyIds[0], systemIds: porter.systemIds[0] });
  r.run(A.recordPayment, { target: { kind: "invoice", invoiceId: porAgr.invoiceId }, amountCents: 26000, method: "check", checkNumber: "3341", receivedOn: porterAnchor });
  const porterVisit1 = r.state.visits.find((v) => r.state.jobs.find((j) => j.id === v.jobId)?.agreement?.termId === porAgr.termId && r.state.jobs.find((j) => j.id === v.jobId)?.agreement?.visitNumber === 1);
  if (porterVisit1?.start) {
    r.at(`${porterVisit1.start.slice(0, 10)}T10:15`).as(JACOB);
    r.run(A.completeJob, { jobId: porterVisit1.jobId, note: "Cleaned coil, checked charge and drain. Filter replaced by homeowner." });
  }

  // Sandpiper: three rooftop units, $780, payment request sent and still unpaid.
  r.at(`${addDays(T, -5)}T09:00`).as(DESTINY);
  const sandAgr = r.run(A.createAgreement, { customerId: sandpiper.customerId, propertyId: sandpiper.propertyIds[0], systemIds: sandpiper.systemIds[0] });
  r.run(A.sendInvoice, { invoiceId: sandAgr.invoiceId });

  // -------------------------------------------------------------------------
  // Quotes and installations
  // -------------------------------------------------------------------------
  // Porter: dehumidifier quote that expired 10 days ago (must be reissued by an owner).
  r.at(`${addDays(T, -41)}T11:00`).as(JACOB);
  const porQuoteJob = r.run(A.createAppointment, { customerId: porter.customerId, propertyId: porter.propertyIds[0], kind: "installation", title: "Whole-home dehumidifier", description: "Install ducted whole-home dehumidifier on the existing air handler.", systemIds: [], durationMin: 180, when: { mode: "unscheduled", reason: "Waiting on quote approval." } });
  const porQuote = r.run(A.createQuote, { jobId: porQuoteJob.jobId, lineItems: [{ description: "Whole-home dehumidifier, 70 pint (ducted)", quantity: 1, unitPriceCents: 185000, taxable: true }, { description: "Installation & duct tie-in", quantity: 1, unitPriceCents: 65000, taxable: false }], deposit: { type: "none" }, notes: "Includes condensate connection to existing drain." });
  r.at(`${addDays(T, -40)}T09:30`);
  r.run(A.sendQuote, { quoteId: porQuote.quoteId });

  // Mendez: sunroom mini split quote expiring in two days.
  r.at(`${addDays(T, -29)}T14:00`).as(JACOB);
  const menJob = r.run(A.createAppointment, { customerId: mendez.customerId, propertyId: mendez.propertyIds[0], kind: "installation", title: "Sunroom ductless mini split", description: "Add a single-zone ductless mini split to the sunroom.", systemIds: [], durationMin: 240, when: { mode: "unscheduled", reason: "Waiting on quote approval." } });
  const menQuote = r.run(A.createQuote, { jobId: menJob.jobId, lineItems: [{ description: "Daikin 12,000 BTU ductless mini split (indoor + outdoor)", quantity: 1, unitPriceCents: 295000, taxable: true }, { description: "Installation labor & line set (up to 15 ft)", quantity: 1, unitPriceCents: 115000, taxable: false }, { description: "Wall bracket & condensate pump", quantity: 1, unitPriceCents: 24000, taxable: true }], deposit: { type: "percent", percent: 25 }, notes: "Price good for 30 days. Outdoor unit on wall bracket by the side porch." });
  r.at(`${addDays(T, -28)}T09:15`);
  r.run(A.sendQuote, { quoteId: menQuote.quoteId });
  const menConvo = r.run(A.startConversation, { customerId: mendez.customerId, jobId: menJob.jobId, subject: "Sunroom mini split quote", body: "Hi Gloria — your quote is in the portal. Happy to answer any questions. — Jacob" });
  r.at(`${addDays(T, -27)}T12:10`).asCustomer(mendez.customerId);
  r.run(A.sendMessage, { conversationId: menConvo.conversationId, body: "Thank you! Still comparing. I'll let you know soon." });
  r.at(`${addDays(T, -27)}T13:00`).as(JACOB);
  r.run(A.markConversationRead, { conversationId: menConvo.conversationId });
  r.as(DESTINY).run(A.markConversationRead, { conversationId: menConvo.conversationId });

  // Bradley: approved install, deposit paid by check, completed, invoiced, partially paid (Venmo).
  r.at(`${addDays(T, -30)}T10:00`).as(JACOB);
  const brJob = r.run(A.createAppointment, { customerId: bradley.customerId, propertyId: bradley.propertyIds[0], kind: "installation", title: "2-zone ductless mini split", description: "Install 2-zone ductless mini split for the sunroom and home office.", systemIds: [], durationMin: 300, when: { mode: "unscheduled", reason: "Waiting on quote approval." } });
  const brQuote = r.run(A.createQuote, { jobId: brJob.jobId, lineItems: [{ description: "Mitsubishi 2-zone ductless heat pump (outdoor unit + 2 wall heads)", quantity: 1, unitPriceCents: 490000, taxable: true }, { description: "Installation labor, line sets & electrical disconnect", quantity: 1, unitPriceCents: 100000, taxable: false }], deposit: { type: "amount", amountCents: 150000 }, notes: "Fixed price. Includes removal of the window unit." });
  r.at(`${addDays(T, -28)}T09:00`);
  r.run(A.sendQuote, { quoteId: brQuote.quoteId });
  r.at(`${addDays(T, -26)}T19:30`).asCustomer(bradley.customerId);
  r.run(A.approveQuote, { quoteId: brQuote.quoteId, version: 1, approvedByName: "Tom Bradley" });
  r.at(`${addDays(T, -25)}T11:00`).as(DESTINY);
  r.run(A.recordPayment, { target: { kind: "deposit", jobId: brJob.jobId, quoteId: brQuote.quoteId }, amountCents: 150000, method: "check", checkNumber: "2207", receivedOn: addDays(T, -25) });
  r.at(`${addDays(T, -20)}T09:00`);
  r.run(A.scheduleVisit, { visitId: brJob.visitId, when: { mode: "manual", start: `${P3}T09:00` } });

  // Past shifts (this week's history) — Jacob and Jordan normally work together.
  const shift = (userId: ID, date: LocalDate, start: string, end?: string): Shift => ({ id: r.id("sh"), userId, startAt: new Date(localToMs(`${date}T${start}`)).toISOString(), endAt: end ? new Date(localToMs(`${date}T${end}`)).toISOString() : undefined, edits: [] });
  const shJacobP3 = shift(JACOB, P3, "07:40", "16:05");
  const shJordanP3 = shift(JORDAN, P3, "07:45", "16:10");
  const shJacobP2 = shift(JACOB, P2, "08:00", "12:30");
  const shJordanP2 = shift(JORDAN, P2, "08:00", "12:15");
  const shJacobP1 = shift(JACOB, P1, "07:40"); // forgotten clock-out
  const shJordanP1 = shift(JORDAN, P1, "07:45", "16:20");
  r.patch((s) => ({ ...s, shifts: [...s.shifts, shJacobP3, shJordanP3, shJacobP2, shJordanP2, shJacobP1, shJordanP1] }));

  r.at(`${P3}T09:10`).as(JACOB);
  r.run(A.startJob, { jobId: brJob.jobId });
  const jt = (userId: ID, shiftId: ID, jobId: ID, date: LocalDate, start: string, end: string): JobTimeEntry => ({ id: r.id("jt"), userId, shiftId, jobId, startAt: new Date(localToMs(`${date}T${start}`)).toISOString(), endAt: new Date(localToMs(`${date}T${end}`)).toISOString(), source: "location", edits: [] });
  r.patch((s) => ({ ...s, jobTime: [...s.jobTime, jt(JORDAN, shJordanP3.id, brJob.jobId, P3, "09:08", "14:32")] }));
  r.at(`${P3}T11:30`).as(JORDAN);
  r.run(A.addMaterial, { jobId: brJob.jobId, catalogItemId: "cat-lineset", quantity: 10 });
  r.run(A.addMaterial, { jobId: brJob.jobId, catalogItemId: "cat-pump", quantity: 1 });
  photo({ customerId: bradley.customerId, propertyId: bradley.propertyIds[0], jobId: brJob.jobId, caption: "Sunroom wall before install (window unit removed)", stage: "before", shared: false, onInvoice: false, uploadedBy: JORDAN, sample: { scene: "ductwork", tone: 1 }, at: `${P3}T09:20` });
  photo({ customerId: bradley.customerId, propertyId: bradley.propertyIds[0], jobId: brJob.jobId, caption: "Outdoor unit set on wall bracket", stage: "during", shared: true, onInvoice: true, uploadedBy: JORDAN, sample: { scene: "condenser", tone: 2 }, at: `${P3}T11:40` });
  photo({ customerId: bradley.customerId, propertyId: bradley.propertyIds[0], jobId: brJob.jobId, caption: "Sunroom head installed and running", stage: "after", shared: true, onInvoice: true, uploadedBy: JACOB, sample: { scene: "minisplit", tone: 0 }, at: `${P3}T14:15` });
  r.at(`${P3}T14:30`).as(JACOB);
  r.run(A.completeJob, { jobId: brJob.jobId, note: "Both zones commissioned. Customer shown remote operation." });
  r.as(DESTINY);
  r.run(A.addSystem, { propertyId: bradley.propertyIds[0], system: { name: "Sunroom & office mini split (2-zone)", type: "Ductless mini split", brand: "Mitsubishi", model: "MXZ-2C20NAHZ", serial: "MT26X04418", installDate: P3, installJobId: brJob.jobId, warrantyNotes: "Manufacturer registration pending — warranty dates not recorded yet." } });
  const brInvoiceId = r.state.jobs.find((j) => j.id === brJob.jobId)!.invoiceId!;
  r.at(`${P2}T10:00`);
  r.run(A.sendInvoice, { invoiceId: brInvoiceId });
  r.at(`${P1}T17:30`).as(JACOB);
  r.run(A.recordPayment, { target: { kind: "invoice", invoiceId: brInvoiceId }, amountCents: 200000, method: "venmo", receivedOn: P1, reference: "Venmo from Tom B. · memo invoice" });

  // Whitaker: install quote approved, scheduled, deposit still pending.
  r.at(`${addDays(T, -12)}T15:00`).as(JACOB);
  const whJob = r.run(A.createAppointment, { customerId: whitaker.customerId, propertyId: whitaker.propertyIds[0], kind: "installation", title: "Heat pump & air handler replacement", description: "Replace the 2005 Trane heat pump and air handler with a new 3-ton system.", systemIds: whitaker.systemIds[0], durationMin: 360, when: { mode: "unscheduled", reason: "Waiting on quote approval." } });
  const whQuote = r.run(A.createQuote, {
    jobId: whJob.jobId,
    lineItems: [
      { description: "Trane 3-ton heat pump, 16 SEER2 (outdoor unit)", quantity: 1, unitPriceCents: 480000, taxable: true },
      { description: "Matching variable-speed air handler", quantity: 1, unitPriceCents: 235000, taxable: true },
      { description: "New pad, disconnect, line-set flush & programmable thermostat", quantity: 1, unitPriceCents: 48000, taxable: true },
      { description: "Installation labor, removal & haul-away of old system", quantity: 1, unitPriceCents: 165000, taxable: false },
    ],
    deposit: { type: "percent", percent: 30 },
    notes: "Includes permit and startup. 30% deposit due before installation day.",
  });
  r.run(A.sendQuote, { quoteId: whQuote.quoteId });
  photo({ customerId: whitaker.customerId, propertyId: whitaker.propertyIds[0], jobId: whJob.jobId, caption: "Existing 2005 outdoor unit (internal — rust at base pan)", stage: "before", shared: false, onInvoice: false, uploadedBy: JACOB, sample: { scene: "condenser", tone: 3 }, at: `${addDays(T, -12)}T14:40` });
  r.at(`${addDays(T, -5)}T20:15`).asCustomer(whitaker.customerId);
  r.run(A.approveQuote, { quoteId: whQuote.quoteId, version: 1, approvedByName: "Lena Whitaker" });
  r.at(`${addDays(T, -4)}T09:30`).as(DESTINY);
  r.run(A.scheduleVisit, { visitId: whJob.visitId, when: { mode: "auto", fromDate: addDays(T, 7) } });
  r.at(`${addDays(T, -2)}T18:40`).asCustomer(whitaker.customerId);
  r.run(A.startConversation, { customerId: whitaker.customerId, jobId: whJob.jobId, subject: "Deposit for the new heat pump", body: "Hi! Can we pay the deposit by check when you come out, or does it need to be paid before install day?" });

  // -------------------------------------------------------------------------
  // Repairs and maintenance
  // -------------------------------------------------------------------------
  // The field-demo day: today if it's a workday morning, otherwise the next workday, so a demo
  // opened in the afternoon or on a weekend still has a fresh day of jobs. Chosen now, after the
  // agreement and installation visits exist, so it's a day with nothing else booked.
  const freeDay = (from: LocalDate, inclusive: boolean) => {
    let d = nextOpen(from, inclusive);
    while (r.state.visits.some((v) => v.status === "scheduled" && v.start?.startsWith(d))) d = nextOpen(d, false);
    return d;
  };
  const W = freeDay(T, open(T) && toLocal(realNowMs).minutes < 12 * 60 + 30);
  const W1 = freeDay(W, false);
  const W2 = nextOpen(W1, false);

  // Natarajan: repair yesterday — approved onsite, materials and photos added, completed → Ready to invoice.
  r.at(`${P1}T08:10`).as(DESTINY);
  const natJob = r.run(A.createAppointment, { customerId: natarajan.customerId, propertyId: natarajan.propertyIds[0], kind: "repair", description: "Outdoor unit not running; upstairs warm.", systemIds: natarajan.systemIds[0], durationMin: 90, when: { mode: "manual", start: `${P1}T13:00` } });
  r.at(`${P1}T13:05`).as(JACOB);
  r.run(A.startJob, { jobId: natJob.jobId });
  r.patch((s) => ({ ...s, jobTime: [...s.jobTime, jt(JORDAN, shJordanP1.id, natJob.jobId, P1, "13:02", "14:20")] }));
  r.at(`${P1}T13:25`);
  r.run(A.recordOnsiteApproval, { jobId: natJob.jobId, approvedByName: "Priya Natarajan", amountCents: 28500, workDescription: "Replace failed run capacitor and pitted contactor on the outdoor unit" });
  r.at(`${P1}T13:40`).as(JORDAN);
  r.run(A.addMaterial, { jobId: natJob.jobId, catalogItemId: "cat-cap", quantity: 1 });
  r.run(A.addMaterial, { jobId: natJob.jobId, catalogItemId: "cat-contactor", quantity: 1 });
  photo({ customerId: natarajan.customerId, propertyId: natarajan.propertyIds[0], jobId: natJob.jobId, caption: "Failed run capacitor (bulged top)", stage: "before", shared: false, onInvoice: false, uploadedBy: JORDAN, sample: { scene: "capacitor", tone: 0 }, at: `${P1}T13:15` });
  photo({ customerId: natarajan.customerId, propertyId: natarajan.propertyIds[0], jobId: natJob.jobId, caption: "New capacitor and contactor installed", stage: "after", shared: false, onInvoice: false, uploadedBy: JORDAN, sample: { scene: "capacitor", tone: 2 }, at: `${P1}T14:05` });
  photo({ customerId: natarajan.customerId, propertyId: natarajan.propertyIds[0], jobId: natJob.jobId, caption: "Garage keypad (internal: access reference)", stage: "other", shared: false, onInvoice: false, uploadedBy: JORDAN, sample: { scene: "thermostat", tone: 1 }, at: `${P1}T13:00` });
  r.at(`${P1}T14:20`);
  r.run(A.completeJob, { jobId: natJob.jobId, note: "Unit running, 21°F temperature split. Advised coil cleaning in spring." });

  // Jacob forgot to clock out yesterday; his last location is from yesterday afternoon (stale, never "live").
  r.patch((s) => ({ ...s, locations: [{ userId: JACOB, last: { at: new Date(localToMs(`${P1}T16:05`)).toISOString(), lat: 34.0959, lng: -81.2067, accuracyM: 10 } }] }));

  // Holt: maintenance (no agreement) today at 11.
  r.at(`${addDays(T, -20)}T10:00`).as(DESTINY);
  r.run(A.createAppointment, { customerId: holt.customerId, propertyId: holt.propertyIds[0], kind: "maintenance", description: "Fall heating tune-up.", systemIds: holt.systemIds[0], durationMin: 60, when: { mode: "manual", start: `${W}T11:00` } });

  // Castillo tomorrow at 10; Sandpiper service call booked over it as an owner exception (a schedule conflict).
  r.at(`${addDays(T, -3)}T10:00`);
  r.run(A.createAppointment, { customerId: castillo.customerId, propertyId: castillo.propertyIds[0], kind: "repair", description: "Thermostat screen is blank and the system won't run.", systemIds: castillo.systemIds[0], durationMin: 60, when: { mode: "manual", start: `${W1}T10:00` } });
  r.at(`${addDays(T, -3)}T08:00`).as(JACOB);
  r.run(A.addBlock, { date: W2, start: "13:00", end: "15:00", note: "Jacob — supply house pickup & permit office" });
  r.at(`${addDays(T, -2)}T09:00`);
  r.run(A.createAppointment, {
    customerId: sandpiper.customerId,
    propertyId: sandpiper.propertyIds[0],
    kind: "repair",
    description: "Rooftop unit #3 tripping its breaker.",
    systemIds: [sandpiper.systemIds[0][2]],
    durationMin: 60,
    when: { mode: "manual", start: `${W1}T10:30`, overrideNote: "Office only allows roof access 10:30–11:30 that day. Jacob takes Sandpiper; Jordan starts at Castillo and Jacob joins after." },
  });
  r.at(`${addDays(T, -2)}T09:30`);
  r.run(A.createAppointment, { customerId: sandpiper.customerId, propertyId: sandpiper.propertyIds[0], kind: "installation", title: "Replace rooftop unit #2 (crane lift)", description: "Remove and replace rooftop unit #2 with a crane lift. Needs a full 8-hour day.", systemIds: [sandpiper.systemIds[0][1]], durationMin: 480, when: { mode: "auto" } });

  // Freeman: no heat — first job today. Ellison rental next door to Holt (ambiguous location example).
  r.at(`${addDays(T, -1)}T16:00`).as(DESTINY);
  r.run(A.createAppointment, { customerId: freeman.customerId, propertyId: freeman.propertyIds[0], kind: "repair", description: "No heat — furnace won't ignite. Customer hears clicking, then nothing.", systemIds: [freeman.systemIds[0][0]], durationMin: 90, when: { mode: "auto", fromDate: W } });
  r.at(`${addDays(T, -1)}T16:30`);
  r.run(A.createAppointment, { customerId: ellison.customerId, propertyId: ellRental, kind: "repair", description: "Heat pump short-cycling (tenant report).", systemIds: [ellRentalSys[0]], durationMin: 60, when: { mode: "manual", start: `${W}T12:30` } });
  r.at(`${addDays(T, -1)}T19:05`).asCustomer(ellison.customerId);
  r.run(A.startConversation, { customerId: ellison.customerId, propertyId: ellRental, subject: "Rental heat pump cycling on and off", body: "Alan says the heat pump at the rental cycles every few minutes. Is the visit still on? He'll be home after 12." });

  // A shared photo on Ellison's home from an earlier visit.
  photo({ customerId: ellison.customerId, propertyId: ellHome, caption: "Outdoor unit after coil cleaning", stage: "after", shared: true, onInvoice: false, uploadedBy: JACOB, sample: { scene: "condenser", tone: 0 }, at: `${addDays(ellisonAnchor, 2)}T11:00` });

  // -------------------------------------------------------------------------
  // Finish: open as Jacob; reminders that were due before now count as already sent.
  // -------------------------------------------------------------------------
  r.patch((s) => ({ ...s, session: { kind: "staff", userId: JACOB } }));
  const nowIso = new Date(realNowMs).toISOString();
  const ran = runDueReminders(r.state, nowIso, r.id).state;
  const backdated: AppState = {
    ...ran,
    reminders: ran.reminders.map((rem) => (rem.status === "sent" && rem.resolvedAt === nowIso ? { ...rem, resolvedAt: rem.dueAt } : rem)),
    notifications: ran.notifications.map((n) => {
      const rem = n.reminderId && ran.reminders.find((x) => x.id === n.reminderId);
      return rem && n.at === nowIso ? { ...n, at: rem.dueAt } : n;
    }),
  };
  backdated.notifications.sort((a, b) => b.at.localeCompare(a.at));
  return backdated;
}
