// Annual maintenance agreements.
//
// $260 per system per year, paid upfront, covering two visits. Only confirmed full payment
// activates a term. The anchor date (purchase/payment date) fixes both visit targets: +6 and +12
// calendar months. Moving visit 1 never moves visit 2's target.

import type { AgreementTerm, Cents, LocalDate, RenewalAnchorRule } from "./types";
import { addDays, addMonths, diffDays } from "./time";

export function agreementPrice(systemCount: number, pricePerSystemCents: Cents): Cents {
  return Math.max(0, systemCount) * pricePerSystemCents;
}

export const TERM_MONTHS = 12;

export function termEndDate(anchor: LocalDate): LocalDate {
  return addMonths(anchor, TERM_MONTHS);
}

/** Visit targets from the original anchor: [{visitNumber: 1, targetDate: anchor+6mo}, {2, anchor+12mo}] */
export function visitTargets(anchor: LocalDate, visitMonths: number[]): { visitNumber: number; targetDate: LocalDate }[] {
  return visitMonths.map((months, i) => ({ visitNumber: i + 1, targetDate: addMonths(anchor, months) }));
}

export const RENEWAL_RULE_LABEL: Record<RenewalAnchorRule, string> = {
  proposed: "Proposed: early renewal starts at the anniversary; late renewal starts at the payment date",
  "always-anniversary": "Always start at the previous term's anniversary",
  "always-payment-date": "Always start at the renewal payment date",
};

/**
 * Renewal anchoring. NOT YET DECIDED by the business: isolated here and configurable.
 * Proposed rule (demo default): paid on/before the anniversary → anchor at the anniversary;
 * paid after it → anchor at the confirmed payment date.
 */
export function renewalAnchor(previousEnd: LocalDate, paidOn: LocalDate, rule: RenewalAnchorRule): { anchor: LocalDate; explanation: string } {
  if (rule === "always-anniversary") return { anchor: previousEnd, explanation: "Starts at the previous term's anniversary (configured rule)." };
  if (rule === "always-payment-date") return { anchor: paidOn, explanation: "Starts at the renewal payment date (configured rule)." };
  if (paidOn <= previousEnd) return { anchor: previousEnd, explanation: "Early renewal: starts at the previous term's anniversary (proposed rule)." };
  return { anchor: paidOn, explanation: "Late renewal: starts at the confirmed payment date (proposed rule)." };
}

export type AgreementDisplayStatus = "awaiting-payment" | "active" | "renewal-due" | "renewal-awaiting-payment" | "ended" | "canceled";

export const AGREEMENT_STATUS_LABEL: Record<AgreementDisplayStatus, string> = {
  "awaiting-payment": "Awaiting payment",
  active: "Active",
  "renewal-due": "Renewal due",
  "renewal-awaiting-payment": "Renewal sent · awaiting payment",
  ended: "Ended · not renewed",
  canceled: "Canceled",
};

/** The term that is currently in force (or most recently was). */
export function currentTerm(terms: AgreementTerm[], today: LocalDate): AgreementTerm | undefined {
  const paid = terms.filter((t) => t.status === "active" || t.status === "ended").sort((a, b) => a.termNumber - b.termNumber);
  const inForce = paid.filter((t) => t.startDate && t.startDate <= today);
  return inForce[inForce.length - 1] ?? paid[0];
}

export function agreementStatus(terms: AgreementTerm[], today: LocalDate, reminderDays: number, canceled?: boolean): AgreementDisplayStatus {
  if (canceled) return "canceled";
  const sorted = [...terms].sort((a, b) => a.termNumber - b.termNumber);
  const paid = sorted.filter((t) => t.status === "active" || t.status === "ended");
  if (paid.length === 0) return "awaiting-payment";
  const latestPaid = paid[paid.length - 1];
  const pendingRenewal = sorted.find((t) => t.status === "awaiting-payment" && t.termNumber > latestPaid.termNumber);
  if (latestPaid.endDate && today >= latestPaid.endDate) return pendingRenewal ? "renewal-awaiting-payment" : "ended";
  if (latestPaid.endDate && diffDays(latestPaid.endDate, today) <= reminderDays) return pendingRenewal ? "renewal-awaiting-payment" : "renewal-due";
  return "active";
}

/** Date the renewal reminder becomes due for a term (30 days before expiration by default). */
export function renewalReminderDate(term: AgreementTerm, reminderDays: number): LocalDate | undefined {
  return term.endDate ? addDays(term.endDate, -reminderDays) : undefined;
}
