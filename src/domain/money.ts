// Money is integer cents everywhere. These helpers are the only place rounding happens.

import type { Cents } from "./types";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function fmtMoney(c: Cents): string {
  return usd.format((c || 0) / 100);
}

/** $520 (no cents when whole dollars) */
export function fmtMoneyShort(c: Cents): string {
  return c % 100 === 0 ? usd0.format(c / 100) : usd.format(c / 100);
}

/** Round half away from zero to the nearest cent. */
export function roundCents(value: number): Cents {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** percent of an amount, rounded to the cent: pctOf(123456, 7.25) */
export function pctOf(amount: Cents, percent: number): Cents {
  // Work in hundredths of a percent to avoid float drift (7.25% → 725).
  const bp = Math.round(percent * 100);
  return roundCents((amount * bp) / 10000);
}

/** Multiply a unit price by a quantity (quantities may be fractional, e.g. 2.5 ft). */
export function lineAmount(unitPriceCents: Cents, quantity: number): Cents {
  return roundCents(unitPriceCents * quantity);
}

/** Parse user input like "1,234.5" or "$80" into cents. Returns null when invalid. */
export function parseMoney(input: string | number): Cents | null {
  if (typeof input === "number") return Number.isFinite(input) ? roundCents(input * 100) : null;
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^-?\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === "" || cleaned === "." || cleaned === "-") return null;
  const [whole, frac = ""] = cleaned.replace("-", "").split(".");
  const cents = Number(whole || "0") * 100 + Number((frac + "00").slice(0, 2));
  return cleaned.startsWith("-") ? -cents : cents;
}

/** cents → "1234.50" for inputs */
export function centsToInput(c: Cents): string {
  return (c / 100).toFixed(2);
}

export function sumCents(values: Cents[]): Cents {
  return values.reduce((a, b) => a + b, 0);
}
