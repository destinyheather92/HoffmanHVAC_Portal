// The invoice PDF's content (payment history) and the text cleaning that keeps lines from
// spreading out. The drawing itself is checked by rendering sample PDFs in a browser.

import { describe, expect, it } from "vitest";
import { harness } from "../data/harness";
import { byId } from "../domain/state";
import type { Payment } from "../domain/types";
import { buildInvoiceModel } from "./invoiceModel";
import { pdfSafe } from "./pdfText";

describe("pdfSafe", () => {
  it("keeps everything the PDF's built-in font can print", () => {
    const ok = "Job #1047 · 2-zone — “per spec” • 3/8 × 3/4 · 45/5 µF · café · ½ ton · €5 ™ …";
    expect(pdfSafe(ok)).toBe(ok);
  });

  it("swaps or drops characters that would make jsPDF space out the whole line", () => {
    expect(pdfSafe("−$1,500.00")).toBe("-$1,500.00");
    expect(pdfSafe("leak test → done ≥ 500")).toBe("leak test -> done >= 500");
    expect(pdfSafe("3:04 PM ok")).toBe("3:04 PM ok");
    expect(pdfSafe("Thanks! 😊👍🏽 ✅")).toBe("Thanks!  ");
    expect(pdfSafe("Đorđe Łukasz Nguyễn")).toBe("?or?e ?ukasz Nguyen");
    expect(pdfSafe("暖房")).toBe("??");
    expect(pdfSafe("a​b\u0007c")).toBe("abc");
  });
});

describe("invoice payment history", () => {
  it("lists every payment with its references, who confirmed it and what was left after it", () => {
    const h = harness();
    const bradley = h.customer("Bradley");
    const inv = h.state.invoices.find((i) => i.customerId === bradley.id && i.jobId)!;
    const m = buildInvoiceModel(h.state, inv.id, h.today())!;

    expect(m.payments).toHaveLength(2);
    const [deposit, venmo] = m.payments;
    expect(deposit).toMatchObject({ method: "Check", amountCents: 150000, balanceAfterCents: m.totalCents - 150000 });
    expect(deposit.appliedAs).toMatch(/^Deposit on quote Q-\d+$/);
    expect(deposit.confirmedBy).toBe(`Recorded by ${byId(h.state.users, "u-destiny")!.name}`);
    expect(deposit.references).toEqual([
      { label: "Check", value: "#2207" },
      { label: "Payment ID", value: expect.any(String) },
    ]);
    expect(venmo).toMatchObject({ method: "Venmo", appliedAs: "Payment on this invoice", balanceAfterCents: m.balanceCents });
    expect(venmo.references[0]).toEqual({ label: "Reference", value: "Venmo from Tom B. · memo invoice" });
    expect(m.paidCents).toBe(350000);
  });

  it("shows the Stripe IDs, card and receipt for an online payment, but not Hoffman's fee", () => {
    const h = harness();
    const bradley = h.customer("Bradley");
    const inv = h.state.invoices.find((i) => i.customerId === bradley.id && i.jobId)!;
    const before = buildInvoiceModel(h.state, inv.id, h.today())!;
    const online: Payment = {
      id: "pay-online",
      customerId: bradley.id,
      target: { kind: "invoice", invoiceId: inv.id },
      amountCents: before.balanceCents,
      method: "card",
      receivedOn: h.today(),
      reference: "Stripe pi_3Test",
      source: "online",
      recordedBy: "system",
      recordedAt: "2026-11-18T19:04:00.000Z",
      provider: { provider: "stripe", livemode: false, paymentIntentId: "pi_3Test", chargeId: "ch_3Test", methodLabel: "Visa •••• 4242", feeCents: 9876, receiptUrl: "https://pay.stripe.com/receipts/x" },
    };
    h.state = { ...h.state, payments: [...h.state.payments, online] };
    const m = buildInvoiceModel(h.state, inv.id, h.today())!;
    const p = m.payments.find((x) => x.id === "pay-online")!;

    expect(p).toMatchObject({ method: "Card (online)", methodDetail: "Visa •••• 4242", confirmedBy: "Verified by Stripe (test mode)", confirmedTime: "14:04", balanceAfterCents: 0 });
    expect(p.references).toEqual([
      { label: "Stripe payment", value: "pi_3Test" },
      { label: "Stripe charge", value: "ch_3Test" },
      { label: "Receipt", value: "View card receipt", url: "https://pay.stripe.com/receipts/x" },
      { label: "Payment ID", value: "pay-online" },
    ]);
    expect(m.balanceCents).toBe(0);
    expect(JSON.stringify(m)).not.toMatch(/9876|98\.76|fee/i);
  });
});
