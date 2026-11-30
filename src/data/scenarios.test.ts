// Acceptance scenarios from the spec, exercised through the same actions the app uses.
// Fixed demo moment: Wednesday 2026-11-18, 10:00 AM America/New_York.

import { describe, expect, it } from "vitest";
import { harness } from "./harness";
import * as A from "./actions";
import { byId } from "../domain/state";
import { summarizeInvoice, currentVersion, approvedVersion, computeTotals } from "../domain/billing";
import { fieldJobView, portalView, shiftsVisibleTo, AccessError } from "../domain/permissions";
import { weekTotals, openShiftFor } from "../domain/timeclock";
import { agendaText } from "../domain/reminders";
import { buildInvoiceModel } from "../pdf/invoiceModel";
import { HOUR, MINUTE } from "../domain/time";
import { readyToInvoice, primaryVisit } from "./selectors";

const DESTINY = "u-destiny";
const JACOB = "u-jacob";
const JORDAN = "u-jordan";

const agreementJobs = (h: ReturnType<typeof harness>, termId: string) => h.state.jobs.filter((j) => j.agreement?.termId === termId);

describe("1 · customer with two properties", () => {
  it("creates properties and equipment once; scheduling and billing use the chosen property by reference", () => {
    const h = harness().as(DESTINY);
    const r = h.run(A.createCustomer, {
      name: "Nadia Brooks",
      kind: "residential",
      billing: { contactName: "Nadia Brooks", email: "nadia@example.com", phone: "(803) 555-0177", address: { line1: "10 Elm St", city: "Columbia", state: "SC", zip: "29201" } },
      properties: [
        { label: "Home", address: { line1: "10 Elm St", city: "Columbia", state: "SC", zip: "29201" }, siteContact: { name: "Nadia", phone: "(803) 555-0177" }, systems: [{ name: "Heat pump", type: "Heat pump", brand: "Trane", model: "XR15", serial: "S1" }] },
        { label: "Lake house", address: { line1: "5 Shoreline Dr", city: "Chapin", state: "SC", zip: "29036" }, siteContact: { name: "Caretaker", phone: "(803) 555-0178" }, team: { gateCode: "7788" }, systems: [{ name: "Upstairs AC", type: "Air conditioner", brand: "Lennox", model: "ML14", serial: "S2" }, { name: "Furnace", type: "Gas furnace", brand: "Lennox", model: "ML180", serial: "S3" }] },
      ],
    });
    expect(h.state.customers.filter((c) => c.name === "Nadia Brooks")).toHaveLength(1);
    expect(h.state.properties.filter((p) => p.customerId === r.customerId)).toHaveLength(2);
    const lake = r.propertyIds[1];
    const appt = h.run(A.createAppointment, { customerId: r.customerId, propertyId: lake, kind: "maintenance", description: "Tune-up", systemIds: r.systemIds[1], durationMin: 0, when: { mode: "auto" } });
    const job = byId(h.state.jobs, appt.jobId)!;
    expect(job.propertyId).toBe(lake);
    expect(byId(h.state.visits, appt.visitId)!.durationMin).toBe(120);
    // Address isn't copied onto the job: editing the property shows everywhere.
    expect(JSON.stringify(job)).not.toContain("Shoreline");
    const agr = h.run(A.createAgreement, { customerId: r.customerId, propertyId: lake, systemIds: r.systemIds[1] });
    expect(byId(h.state.invoices, agr.invoiceId)!.propertyId).toBe(lake);
    h.run(A.updateProperty, { propertyId: lake, patch: { siteContact: { name: "New caretaker", phone: "(803) 555-0199" } } });
    expect(h.state.jobs.filter((j) => j.customerId === r.customerId)).toHaveLength(1);
    // A duplicate customer isn't created for another address.
    expect(() => h.run(A.createCustomer, { name: "Nadia Brooks", kind: "residential", billing: { contactName: "", email: "nadia@example.com", phone: "(803) 555-0177", address: { line1: "1 A St", city: "C", state: "SC", zip: "1" } }, properties: [{ label: "X", address: { line1: "1 A St", city: "C", state: "SC", zip: "1" }, siteContact: { name: "", phone: "" } }] })).toThrow(/already exists/);
  });
});

describe("2 · two-system agreement for $520", () => {
  it("activates only after confirmed full payment and creates exactly two 2-hour visits at +6/+12 months", () => {
    const h = harness().as(DESTINY);
    const ell = h.customer("Ellison");
    const rental = h.state.properties.find((p) => p.customerId === ell.id && p.label.startsWith("Rental"))!;
    const systems = h.state.systems.filter((s) => s.propertyId === rental.id).map((s) => s.id);
    // Make the targets interesting: existing work at 9 on the 6-month date, a closed 12-month date.
    const holt = h.customer("Holt");
    h.run(A.createAppointment, { customerId: holt.id, propertyId: h.state.properties.find((p) => p.customerId === holt.id)!.id, kind: "repair", description: "Existing work", systemIds: [], durationMin: 60, when: { mode: "manual", start: "2027-05-18T09:00" } });
    h.run(A.addClosedDate, { date: "2027-11-18", label: "Closed for test" });

    const agr = h.run(A.createAgreement, { customerId: ell.id, propertyId: rental.id, systemIds: systems });
    const inv = byId(h.state.invoices, agr.invoiceId)!;
    expect(computeTotals(inv.lineItems, inv.taxRatePct).totalCents).toBe(52000);

    h.run(A.sendInvoice, { invoiceId: agr.invoiceId });
    expect(agreementJobs(h, agr.termId)).toHaveLength(0); // sent invoice alone: nothing
    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: agr.invoiceId }, amountCents: 20000, method: "cash", receivedOn: h.today() });
    expect(agreementJobs(h, agr.termId)).toHaveLength(0); // partial payment: nothing
    expect(byId(h.state.terms, agr.termId)!.status).toBe("awaiting-payment");

    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: agr.invoiceId }, amountCents: 32000, method: "check", checkNumber: "5512", receivedOn: h.today() });
    const term = byId(h.state.terms, agr.termId)!;
    expect(term.status).toBe("active");
    expect(term.anchorDate).toBe("2026-11-18");
    expect(term.endDate).toBe("2027-11-18");
    const jobs = agreementJobs(h, agr.termId);
    expect(jobs.map((j) => j.agreement!.visitNumber).sort()).toEqual([1, 2]);
    const visits = jobs.map((j) => primaryVisit(h.state, j.id)!).sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
    expect(visits.map((v) => v.durationMin)).toEqual([120, 120]);
    expect(visits.map((v) => v.targetDate)).toEqual(["2027-05-18", "2027-11-18"]);
    expect(visits[0].start).toBe("2027-05-18T10:30"); // 30-minute gap after the 9–10 visit
    expect(visits[1].start).toBe("2027-11-19T09:00"); // closed date skipped

    // Repeat activation / payment attempts: no duplicates.
    const before = h.state.jobs.length;
    h.state = A.activateTermIfPaid(h.state, agr.termId, h.today(), { now: h.now(), id: (p) => `${p}-x` });
    expect(() => h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: agr.invoiceId }, amountCents: 100, method: "cash", receivedOn: h.today() })).toThrow(/more than/);
    expect(() => h.run(A.createAgreement, { customerId: ell.id, propertyId: rental.id, systemIds: systems })).toThrow(/already covered/);
    expect(h.state.jobs.length).toBe(before);
  });

  it("online checkout: pending/failed change nothing; success activates once; replayed events are ignored", () => {
    const h = harness();
    const sand = h.customer("Sandpiper");
    const agreement = h.state.agreements.find((a) => a.customerId === sand.id)!;
    const term = h.state.terms.find((t) => t.agreementId === agreement.id)!;
    h.asCustomer(sand.id);
    const c1 = h.run(A.startCheckout, { target: { kind: "invoice", invoiceId: term.invoiceId }, method: "card" });
    expect(c1.amountCents).toBe(78000);
    h.run(A.simulateCheckoutOutcome, { checkoutId: c1.checkoutId, outcome: "failure" });
    const c2 = h.run(A.startCheckout, { target: { kind: "invoice", invoiceId: term.invoiceId }, method: "cash-app-pay" });
    h.run(A.simulateCheckoutOutcome, { checkoutId: c2.checkoutId, outcome: "pending" });
    expect(summarizeInvoice(byId(h.state.invoices, term.invoiceId)!, h.state.payments, h.today()).balanceCents).toBe(78000);
    expect(agreementJobs(h, term.id)).toHaveLength(0);

    const ok = h.run(A.simulateCheckoutOutcome, { checkoutId: c2.checkoutId, outcome: "success" });
    expect(ok.applied).toBe(true);
    expect(byId(h.state.terms, term.id)!.status).toBe("active");
    expect(agreementJobs(h, term.id)).toHaveLength(2);
    expect(agreementJobs(h, term.id).map((j) => primaryVisit(h.state, j.id)!.durationMin)).toEqual([180, 180]);
    const payments = h.state.payments.length;
    const replay = h.run(A.replayPaymentEvent, { checkoutId: c2.checkoutId });
    expect(replay.applied).toBe(false);
    const second = h.run(A.simulateCheckoutOutcome, { checkoutId: c2.checkoutId, outcome: "success" }); // provider sends success twice
    expect(second.applied).toBe(false);
    expect(h.state.payments.length).toBe(payments);
    expect(agreementJobs(h, term.id)).toHaveLength(2);
  });
});

describe("3 · moving visits to the next fitting slot", () => {
  it("weekend target moves to Monday; visit 2 stays anchored to the original purchase even when visit 1 moves", () => {
    const h = harness().as(DESTINY);
    const ell = h.customer("Ellison");
    const rental = h.state.properties.find((p) => p.customerId === ell.id && p.label.startsWith("Rental"))!;
    const systems = h.state.systems.filter((s) => s.propertyId === rental.id).map((s) => s.id);
    const agr = h.run(A.createAgreement, { customerId: ell.id, propertyId: rental.id, systemIds: systems });
    // Paid by Venmo on Sunday Nov 15 → +6 months = Saturday May 15.
    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: agr.invoiceId }, amountCents: 52000, method: "venmo", receivedOn: "2026-11-15", reference: "Venmo memo" });
    const [v1, v2] = agreementJobs(h, agr.termId).sort((a, b) => a.agreement!.visitNumber - b.agreement!.visitNumber).map((j) => primaryVisit(h.state, j.id)!);
    expect(v1.targetDate).toBe("2027-05-15");
    expect(v1.start).toBe("2027-05-17T09:00");
    expect(v2.targetDate).toBe("2027-11-15");
    expect(v2.start).toBe("2027-11-15T09:00");
    h.run(A.scheduleVisit, { visitId: v1.id, when: { mode: "auto", fromDate: "2027-05-20" } });
    expect(byId(h.state.visits, v1.id)!.start).toBe("2027-05-20T09:00");
    expect(byId(h.state.visits, v2.id)).toMatchObject({ targetDate: "2027-11-15", start: "2027-11-15T09:00" });
  });

  it("month-end anchor and holiday: May 31 → Nov 30, and May 31 (Memorial Day sample closure) → June 1", () => {
    const h = harness();
    const ell = h.customer("Ellison");
    const agreement = h.state.agreements.find((a) => a.customerId === ell.id)!;
    const term = h.state.terms.find((t) => t.agreementId === agreement.id)!;
    expect(term.anchorDate).toBe("2026-05-31");
    const visits = agreementJobs(h, term.id).map((j) => primaryVisit(h.state, j.id)!).sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
    expect(visits.map((v) => v.targetDate)).toEqual(["2026-11-30", "2027-05-31"]);
    expect(visits[1].start).toBe("2027-06-01T09:00");
  });

  it("a full day pushes to the next day; an 8-hour visit can't auto-schedule and says why", () => {
    const h = harness().as(DESTINY);
    const castillo = h.customer("Castillo");
    const prop = h.state.properties.find((p) => p.customerId === castillo.id)!;
    h.run(A.createAppointment, { customerId: castillo.id, propertyId: prop.id, kind: "installation", description: "All day", systemIds: [], durationMin: 360, when: { mode: "manual", start: "2026-12-14T09:00" } });
    const r = h.run(A.createAppointment, { customerId: castillo.id, propertyId: prop.id, kind: "repair", description: "Follow-up", systemIds: [], durationMin: 60, when: { mode: "auto", fromDate: "2026-12-14" } });
    expect(r.start).toBe("2026-12-15T09:00");
    const sand = h.customer("Sandpiper");
    const rooftop = h.jobsFor(sand.id).find((j) => j.title.includes("rooftop unit #2"))!;
    const v = primaryVisit(h.state, rooftop.id)!;
    expect(v.status).toBe("needs-scheduling");
    expect(v.needsSchedulingReason).toMatch(/never split/);
    // Booking manually inside extended hours is an explicit owner choice.
    h.run(A.scheduleVisit, { visitId: v.id, when: { mode: "manual", start: "2026-12-16T09:00", extended: true } });
    expect(byId(h.state.visits, v.id)!.status).toBe("scheduled");
    expect(() => h.run(A.scheduleVisit, { visitId: v.id, when: { mode: "manual", start: "2026-12-16T10:00", extended: true } })).toThrow(/scheduling rule/);
  });
});

describe("4 · renewal", () => {
  it("keeps the final paid visit (moved past the anniversary) and creates next-term visits only after payment", () => {
    const h = harness().as(DESTINY);
    const porter = h.customer("Porter");
    const agreement = h.state.agreements.find((a) => a.customerId === porter.id)!;
    const t1 = h.state.terms.find((t) => t.agreementId === agreement.id)!;
    expect(t1.endDate).toBe("2026-12-08");
    const finalVisit = agreementJobs(h, t1.id).map((j) => primaryVisit(h.state, j.id)!).find((v) => v.targetDate === "2026-12-08")!;
    expect(finalVisit.start).toBe("2026-12-09T09:00"); // anniversary is a (sample) closed day

    const ren = h.run(A.renewAgreement, { agreementId: agreement.id });
    expect(agreementJobs(h, ren.termId)).toHaveLength(0); // unpaid renewal: no new visits
    expect(h.run(A.renewAgreement, { agreementId: agreement.id }).termId).toBe(ren.termId); // no duplicate renewal

    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: ren.invoiceId }, amountCents: 26000, method: "cash", receivedOn: h.today() });
    const t2 = byId(h.state.terms, ren.termId)!;
    expect(t2.anchorDate).toBe("2026-12-08"); // proposed rule: early renewal starts at the anniversary
    expect(agreementJobs(h, t2.id).map((j) => primaryVisit(h.state, j.id)!.targetDate).sort()).toEqual(["2027-06-08", "2027-12-08"]);
    expect(agreementJobs(h, t1.id)).toHaveLength(2);
    expect(byId(h.state.visits, finalVisit.id)!.status).toBe("scheduled");
  });

  it("late renewal anchors to the payment date (proposed rule); renewal reminder is suppressed once renewed", () => {
    const h = harness().as(DESTINY);
    const porter = h.customer("Porter");
    const agreement = h.state.agreements.find((a) => a.customerId === porter.id)!;
    h.advance(40 * 24 * HOUR); // past Dec 8
    const ren = h.run(A.renewAgreement, { agreementId: agreement.id });
    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: ren.invoiceId }, amountCents: 26000, method: "cash", receivedOn: h.today() });
    expect(byId(h.state.terms, ren.termId)!.anchorDate).toBe(h.today());

    const ell = h.customer("Ellison");
    const eAgr = h.state.agreements.find((a) => a.customerId === ell.id)!;
    const eTerm = h.state.terms.find((t) => t.agreementId === eAgr.id)!;
    const pending = h.state.reminders.find((r) => r.key === `renewal:${eTerm.id}`)!;
    expect(pending.status).toBe("pending");
    const eRen = h.run(A.renewAgreement, { agreementId: eAgr.id });
    expect(h.state.reminders.find((r) => r.id === pending.id)!.status).toBe("pending"); // unpaid renewal: still remind
    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: eRen.invoiceId }, amountCents: 52000, method: "check", checkNumber: "77", receivedOn: h.today() });
    expect(h.state.reminders.find((r) => r.id === pending.id)).toMatchObject({ status: "canceled", reason: "Agreement renewed (renewal paid)" });
  });
});

describe("5 · repair: approve onsite → materials/photos → complete → review → send", () => {
  it("creates the draft without retyping, never emails on completion, and sends a PDF invoice due immediately", () => {
    const h = harness();
    const freeman = h.customer("Freeman");
    const job = h.jobsFor(freeman.id)[0];
    h.as(JORDAN).run(A.startJob, { jobId: job.id });
    h.as(JACOB).run(A.recordOnsiteApproval, { jobId: job.id, approvedByName: "Lucas Freeman", amountCents: 24000, workDescription: "Replace hot surface igniter and clean flame sensor" });
    const j1 = byId(h.state.jobs, job.id)!;
    expect(j1.approval).toMatchObject({ recordedBy: JACOB, approvedByName: "Lucas Freeman" });
    expect(j1.invoiceId).toBeDefined();
    h.as(JORDAN).run(A.addMaterial, { jobId: job.id, catalogItemId: "cat-igniter", quantity: 1 });
    h.run(A.addMaterial, { jobId: job.id, catalogItemId: "cat-igniter", quantity: 1 }); // same item again → quantity 2, not a duplicate
    h.run(A.addPhoto, { id: "ph-test1", propertyId: job.propertyId, jobId: job.id, caption: "Cracked igniter", stage: "before", width: 10, height: 10, bytes: 100 });
    h.run(A.completeJob, { jobId: job.id });
    expect(readyToInvoice(h.state).map((j) => j.id)).toContain(job.id);
    const inv = byId(h.state.invoices, j1.invoiceId!)!;
    expect(inv.status).toBe("draft");
    expect(inv.lineItems.filter((l) => l.source === "material")).toHaveLength(1);
    expect(inv.lineItems.find((l) => l.source === "material")).toMatchObject({ quantity: 2, billable: false });
    expect(h.state.notifications.some((n) => n.attachment?.invoiceId === inv.id)).toBe(false);

    h.as(DESTINY).run(A.setPhotoVisibility, { photoId: "ph-test1", onInvoice: true });
    const sent = h.run(A.sendInvoice, { invoiceId: inv.id });
    const after = byId(h.state.invoices, inv.id)!;
    expect(after.status).toBe("sent");
    expect(after.dueOn).toBe(after.issuedOn);
    const email = h.state.notifications.find((n) => sent.notificationIds.includes(n.id) && n.channel === "email")!;
    expect(email.attachment).toEqual({ name: `${inv.number}.pdf`, invoiceId: inv.id });
    expect(email.link).toContain(`/portal/${freeman.portalToken}/invoices/${inv.id}`);
    const model = buildInvoiceModel(h.state, inv.id, h.today())!;
    expect(model.totalCents).toBe(24000);
    expect(model.photos.map((p) => p.id)).toEqual(["ph-test1"]);
    expect(JSON.stringify(model)).not.toMatch(/crawlspace|Small dog/);
  });
});

describe("6 · installation quote → approve → deposit → start → invoice the balance", () => {
  it("blocks start until the percentage deposit is paid, then invoices only what remains", () => {
    const h = harness();
    const mendez = h.customer("Mendez");
    const job = h.jobsFor(mendez.id)[0];
    const quote = byId(h.state.quotes, job.quoteId!)!;
    h.asCustomer(mendez.id).run(A.approveQuote, { quoteId: quote.id, version: 1, approvedByName: "Gloria Mendez" });
    const appr = approvedVersion(byId(h.state.quotes, quote.id)!)!;
    expect(appr.approvedTotalCents).toBe(449950);
    expect(() => h.as(JACOB).run(A.startJob, { jobId: job.id })).toThrow(/Deposit pending/);
    h.asCustomer(mendez.id);
    const chk = h.run(A.startCheckout, { target: { kind: "deposit", jobId: job.id, quoteId: quote.id }, method: "card" });
    expect(chk.amountCents).toBe(112488); // 25% of $4,499.50, rounded to the cent
    h.run(A.simulateCheckoutOutcome, { checkoutId: chk.checkoutId, outcome: "success" });
    h.as(JACOB).run(A.startJob, { jobId: job.id });
    h.run(A.completeJob, { jobId: job.id });
    const inv = byId(h.state.invoices, byId(h.state.jobs, job.id)!.invoiceId!)!;
    h.as(DESTINY).run(A.sendInvoice, { invoiceId: inv.id });
    const s = summarizeInvoice(byId(h.state.invoices, inv.id)!, h.state.payments, h.today());
    expect(s.totalCents).toBe(449950);
    expect(s.depositCreditCents).toBe(112488);
    expect(s.balanceCents).toBe(337462);
  });

  it("dollar deposit (seeded Bradley install): total − deposit − payments = balance", () => {
    const h = harness();
    const br = h.customer("Bradley");
    const inv = h.state.invoices.find((i) => i.customerId === br.id)!;
    const s = summarizeInvoice(inv, h.state.payments, h.today(), h.state.settings.invoices.overdueAfterDays);
    expect([s.totalCents, s.depositCreditCents, s.paidCents, s.balanceCents, s.status]).toEqual([614500, 150000, 350000, 264500, "partial"]);
  });

  it("expired quotes must be reissued by an owner; revisions never overwrite the approved version", () => {
    const h = harness();
    const porter = h.customer("Porter");
    const qJob = h.jobsFor(porter.id).find((j) => j.quoteId)!;
    const q = byId(h.state.quotes, qJob.quoteId!)!;
    expect(() => h.asCustomer(porter.id).run(A.approveQuote, { quoteId: q.id, version: 1, approvedByName: "Kay" })).toThrow(/expired/);
    h.as(JACOB).run(A.reissueQuote, { quoteId: q.id });
    const v2 = currentVersion(byId(h.state.quotes, q.id)!);
    expect(v2).toMatchObject({ version: 2, status: "sent", issuedOn: "2026-11-18", expiresOn: "2026-12-18" });
    h.asCustomer(porter.id).run(A.approveQuote, { quoteId: q.id, version: 2, approvedByName: "Kay Porter" });

    h.as(JACOB).run(A.reviseQuote, { quoteId: q.id });
    h.run(A.updateQuoteDraft, { quoteId: q.id, lineItems: [{ description: "Bigger dehumidifier", quantity: 1, unitPriceCents: 300000 }] });
    const after = byId(h.state.quotes, q.id)!;
    expect(approvedVersion(after)!.version).toBe(2);
    expect(approvedVersion(after)!.approvedTotalCents).toBe(259250);
    const portal = portalView(h.state, porter.id, h.now())!;
    expect(portal.quotes.find((x) => x.id === q.id)).toMatchObject({ version: 2, status: "approved", revisionPending: true });
  });
});

describe("7 · recording a check and cash", () => {
  it("requires the check number and shows who recorded each payment", () => {
    const h = harness().as(DESTINY);
    const inv = h.state.invoices.find((i) => i.customerId === h.customer("Bradley").id)!;
    expect(() => h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: inv.id }, amountCents: 100000, method: "check", receivedOn: h.today() })).toThrow(/Check number/);
    h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: inv.id }, amountCents: 100000, method: "check", checkNumber: "4471", receivedOn: h.today() });
    h.as(JACOB).run(A.recordPayment, { target: { kind: "invoice", invoiceId: inv.id }, amountCents: 50000, method: "cash", receivedOn: h.today() });
    const s = summarizeInvoice(byId(h.state.invoices, inv.id)!, h.state.payments, h.today());
    expect(s.balanceCents).toBe(114500);
    const check = s.payments.find((p) => p.checkNumber === "4471")!;
    expect(check).toMatchObject({ method: "check", recordedBy: DESTINY, source: "manual" });
    expect(s.payments.find((p) => p.method === "cash")!.recordedBy).toBe(JACOB);
  });
});

describe("8 · photos and private notes", () => {
  it("shares only selected photos; internal photos and team notes never reach the portal or invoice", () => {
    const h = harness().as(DESTINY);
    const nat = h.customer("Natarajan");
    const photos = h.state.photos.filter((p) => p.customerId === nat.id);
    expect(photos).toHaveLength(3);
    expect(portalView(h.state, nat.id, h.now())!.photos).toHaveLength(0);
    h.run(A.setPhotoVisibility, { photoId: photos[0].id, shared: true });
    h.run(A.setPhotoVisibility, { photoId: photos[1].id, onInvoice: true });
    const portal = portalView(h.state, nat.id, h.now())!;
    expect(portal.photos.map((p) => p.id).sort()).toEqual([photos[0].id, photos[1].id].sort());
    const json = JSON.stringify(portal);
    expect(json).not.toContain("Garage code 3305");
    expect(json).not.toContain(photos[2].id);
    const job = h.jobsFor(nat.id)[0];
    const model = buildInvoiceModel(h.state, job.invoiceId!, h.today())!;
    expect(model.photos.map((p) => p.id)).toEqual([photos[1].id]);
    expect(JSON.stringify(model)).not.toContain("3305 Wren Hollow Ct\",\"gate");
    expect(JSON.stringify(model)).not.toContain("Garage code");
  });
});

describe("9 · portal messages and reminders", () => {
  it("notifies the other side only, never echoing the sender", () => {
    const h = harness();
    const wh = h.customer("Whitaker");
    const convo = h.state.conversations.find((c) => c.customerId === wh.id)!;
    const before = h.state.notifications.length;
    h.asCustomer(wh.id).run(A.sendMessage, { conversationId: convo.id, body: "Also, what time will you arrive?" });
    const fromCustomer = h.state.notifications.slice(0, h.state.notifications.length - before);
    expect(fromCustomer.some((n) => n.to.kind === "customer")).toBe(false);
    expect(fromCustomer.filter((n) => n.channel === "in-app").map((n) => n.to.id).sort()).toEqual([DESTINY, JACOB]);
    const mid = h.state.notifications.length;
    h.as(DESTINY).run(A.sendMessage, { conversationId: convo.id, body: "Check is fine — we'll collect it before we start." });
    const fromOwner = h.state.notifications.slice(0, h.state.notifications.length - mid);
    expect(fromOwner.every((n) => n.to.kind === "customer")).toBe(true);
    expect(fromOwner.map((n) => n.channel).sort()).toEqual(["email", "sms"]);
    expect(fromOwner[0].link).toContain(`/portal/${wh.portalToken}/messages/${convo.id}`);
  });

  it("sends due reminders once, cancels stale ones on reschedule/cancel/approval, and confirms short-notice bookings", () => {
    const h = harness().as(DESTINY);
    const sentBefore = h.state.reminders.filter((r) => r.status === "sent").length;
    h.advance(1 * HOUR);
    const r1 = h.run(A.runReminders, {});
    expect(r1.sent).toBeGreaterThan(0);
    expect(h.run(A.runReminders, {}).sent).toBe(0); // no duplicates
    expect(h.state.reminders.filter((r) => r.status === "sent").length).toBe(sentBefore + r1.sent);

    const wh = h.customer("Whitaker");
    const install = primaryVisit(h.state, h.jobsFor(wh.id)[0].id)!;
    const old = h.state.reminders.find((r) => r.status === "pending" && r.refs.visitId === install.id && r.kind === "appointment-24h")!;
    h.run(A.scheduleVisit, { visitId: install.id, when: { mode: "auto", fromDate: "2026-12-02" } });
    expect(h.state.reminders.find((r) => r.id === old.id)!.status).toBe("canceled");
    expect(h.state.reminders.find((r) => r.id === old.id)!.reason).toMatch(/rescheduled/);
    expect(h.state.reminders.some((r) => r.status === "pending" && r.refs.visitId === install.id && r.key.endsWith(byId(h.state.visits, install.id)!.start!))).toBe(true);
    h.run(A.cancelVisit, { visitId: install.id, reason: "Customer postponed" });
    expect(h.state.reminders.filter((r) => r.refs.visitId === install.id && r.status === "pending")).toHaveLength(0);
    expect(h.state.reminders.some((r) => r.refs.visitId === install.id && r.reason === "Appointment canceled")).toBe(true);

    // Quote reminder canceled on approval.
    const castillo = h.customer("Castillo");
    const job = h.jobsFor(castillo.id)[0];
    h.as(JACOB);
    const q = h.run(A.createQuote, { jobId: job.id, lineItems: [{ description: "New thermostat", quantity: 1, unitPriceCents: 30000 }], deposit: { type: "none" } });
    h.run(A.sendQuote, { quoteId: q.quoteId });
    const qr = h.state.reminders.find((r) => r.refs.quoteId === q.quoteId && r.status === "pending")!;
    expect(qr.kind).toBe("quote-expiring");
    h.asCustomer(castillo.id).run(A.approveQuote, { quoteId: q.quoteId, version: 1, approvedByName: "Evan" });
    expect(h.state.reminders.find((r) => r.id === qr.id)).toMatchObject({ status: "canceled", reason: "Quote approved" });

    // Booked less than 24 hours ahead → confirmation instead of a late 24-hour reminder.
    h.as(DESTINY);
    const holt = h.customer("Holt");
    const b = h.run(A.createAppointment, { customerId: holt.id, propertyId: h.state.properties.find((p) => p.customerId === holt.id)!.id, kind: "repair", description: "Short notice", systemIds: [], durationMin: 30, when: { mode: "manual", start: "2026-11-18T14:15" } });
    const keys = h.state.reminders.filter((r) => r.refs.visitId === b.visitId).map((r) => r.kind);
    expect(keys).toContain("appointment-confirmation");
    expect(keys).not.toContain("appointment-24h");
  });

  it("includes owner time blocks in Jacob's agenda without notifying customers", () => {
    const h = harness();
    const block = h.state.blocks[0];
    expect(agendaText(h.state, block.date)).toContain("Unavailable: Jacob — supply house");
    expect(h.state.reminders.some((r) => JSON.stringify(r.refs).includes(block.id))).toBe(false);
  });
});

describe("10 · Jordan's workday", () => {
  it("clocks in, links time to a job on arrival, survives a refresh, and stops tracking at clock-out", () => {
    const h = harness().as(JORDAN);
    h.run(A.clockIn, {});
    expect(() => h.run(A.clockIn, {})).toThrow(/Already clocked in/);
    const freemanJob = h.jobsFor(h.customer("Freeman").id)[0];
    const arrive = h.run(A.simulateLocation, { userId: JORDAN, sim: { mode: "arrive", jobId: freemanJob.id } });
    expect(arrive.outcome).toMatch(/Arrived/);
    h.advance(45 * MINUTE);
    h.run(A.simulateLocation, { userId: JORDAN, sim: { mode: "leave" } });
    expect(openShiftFor(h.state.shifts, JORDAN)).toBeDefined(); // leaving doesn't clock out

    // "Refresh": the saved state round-trips with running timestamps intact.
    const shiftStart = openShiftFor(h.state.shifts, JORDAN)!.startAt;
    h.state = JSON.parse(JSON.stringify(h.state));
    expect(openShiftFor(h.state.shifts, JORDAN)!.startAt).toBe(shiftStart);

    const entry = h.state.jobTime.find((e) => e.userId === JORDAN && e.jobId === freemanJob.id)!;
    expect(entry.source).toBe("location");
    expect(Date.parse(entry.endAt!) - Date.parse(entry.startAt)).toBe(45 * MINUTE);

    // Next door to each other: Holt (92) and Ellison rental (88) → ask, don't guess.
    const holtJob = h.jobsFor(h.customer("Holt").id)[0];
    const amb = h.run(A.simulateLocation, { userId: JORDAN, sim: { mode: "arrive", jobId: holtJob.id } });
    expect(amb.outcome).toMatch(/Couldn't tell/);
    expect(h.state.locations.find((l) => l.userId === JORDAN)!.pendingChoice!.jobIds).toHaveLength(2);
    h.run(A.chooseLocationJob, { userId: JORDAN, jobId: holtJob.id });
    h.run(A.simulateLocation, { userId: JORDAN, sim: { mode: "unavailable" } });
    expect(h.state.locations.find((l) => l.userId === JORDAN)!.pendingChoice).toBeDefined();

    h.advance(30 * MINUTE);
    h.run(A.clockOut, {});
    expect(h.state.locations.find((l) => l.userId === JORDAN)!.last).toBeUndefined();
    expect(() => h.run(A.simulateLocation, { userId: JORDAN, sim: { mode: "leave" } })).toThrow(/Not collected/);
    const week = weekTotals(h.state.shifts, h.state.jobTime, JORDAN, h.today(), h.now());
    expect(week.workedMs).toBeGreaterThan(week.jobMs);

    // Owner corrects his clock-out with a reason; the change is kept.
    const todayShift = h.state.shifts.find((s) => s.userId === JORDAN && s.startAt === shiftStart)!;
    h.as(DESTINY).run(A.correctShift, { shiftId: todayShift.id, endAt: new Date(Date.parse(todayShift.endAt!) - 10 * MINUTE).toISOString(), reason: "Clocked out late from home" });
    expect(byId(h.state.shifts, todayShift.id)!.edits[0]).toMatchObject({ by: DESTINY, field: "end", reason: "Clocked out late from home" });
  });

  it("owner closes Jacob's forgotten clock-out from yesterday", () => {
    const h = harness().as(DESTINY);
    const open = openShiftFor(h.state.shifts, JACOB)!;
    expect(open).toBeDefined();
    h.run(A.correctShift, { shiftId: open.id, endAt: new Date(Date.parse(open.startAt) + 8.5 * HOUR).toISOString(), reason: "Forgot to clock out; left at 4:10 PM" });
    expect(openShiftFor(h.state.shifts, JACOB)).toBeUndefined();
    expect(h.state.locations.find((l) => l.userId === JACOB)!.last).toBeUndefined();
  });
});

describe("11 · access rules (demo of what the server will enforce)", () => {
  it("Jordan can't see or change money, others' time, or settings", () => {
    const h = harness().as(JORDAN);
    const inv = h.state.invoices[0];
    expect(() => h.run(A.recordPayment, { target: { kind: "invoice", invoiceId: inv.id }, amountCents: 100, method: "cash", receivedOn: h.today() })).toThrow(AccessError);
    expect(() => h.run(A.sendInvoice, { invoiceId: inv.id })).toThrow(AccessError);
    expect(() => h.run(A.updateSettings, { patch: { tax: { ratePct: 1 } } })).toThrow(AccessError);
    expect(() => h.run(A.correctShift, { shiftId: h.state.shifts[0].id, reason: "x" })).toThrow(AccessError);
    const jordan = h.state.users.find((u) => u.id === JORDAN)!;
    expect(shiftsVisibleTo(h.state, jordan).every((s) => s.userId === JORDAN)).toBe(true);
    const job = h.jobsFor(h.customer("Natarajan").id)[0];
    const view = JSON.stringify(fieldJobView(h.state, job.id));
    expect(view).not.toMatch(/Cents|invoice|price/i);
    expect(view).toContain("Garage code 3305"); // site access info is for the crew
  });

  it("a customer's portal holds only their own customer-safe records", () => {
    const h = harness();
    const sand = h.customer("Sandpiper");
    const json = JSON.stringify(portalView(h.state, sand.id, h.now()));
    expect(json).not.toContain("Roof hatch key"); // private access note
    expect(json).not.toContain("Office only allows roof access"); // owner's conflict note
    expect(json).not.toMatch(/Whitaker|Ellison|shift|accuracyM/);
    const ell = h.customer("Ellison");
    const ej = JSON.stringify(portalView(h.state, ell.id, h.now()));
    expect(ej).not.toMatch(/#4412|Biscuit|Breaker panel/);
    expect(ej).toContain("Rental — Brookfield Ct");
  });
});
