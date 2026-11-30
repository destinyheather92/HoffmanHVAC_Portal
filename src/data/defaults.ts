// Starting settings, staff and catalog for the demo.
// Business contact details come from hoffmanhvacllc.com. Everything else here (prices, tax rate,
// Venmo handle, closures) is demo data, labeled in the UI, and editable in Settings.

import type { CatalogItem, Settings, StaffUser } from "../domain/types";
import { BUSINESS_TZ } from "../domain/time";

export const DEFAULT_SETTINGS: Settings = {
  business: {
    name: "Hoffman HVAC LLC",
    phone: "(803) 457-0268",
    email: "hoffmanhvac431@gmail.com",
    address: { line1: "2421 Robin Crest", city: "West Columbia", state: "SC", zip: "29169" },
    website: "hoffmanhvacllc.com",
    tagline: "Your Comfort. Our Craft.",
  },
  schedule: {
    timeZone: BUSINESS_TZ,
    workDays: [1, 2, 3, 4, 5],
    autoStart: "09:00",
    autoEnd: "15:00",
    extendedEnd: "17:00",
    gapMin: 30,
    minutesPerSystem: 60,
    searchDays: 120,
  },
  agreements: {
    pricePerSystemCents: 26000,
    visitMonths: [6, 12],
    renewalReminderDays: 30,
    renewalAnchorRule: "proposed",
  },
  quotes: { validDays: 30, expiryReminderDays: 3 },
  invoices: { overdueAfterDays: 14 },
  tax: { enabled: true, ratePct: 5, label: "Demo tax rate (placeholder — not a real rate)" },
  reminders: {
    agendaTime: "07:00",
    appointmentHoursBefore: 24,
    serviceExtraHoursBefore: 1,
    confirmWhenUnder24h: true,
    jacobChannels: { email: true, sms: true },
  },
  payments: {
    cardProvider: "Stripe (planned) — simulated in this demo",
    cashAppPay: true,
    venmo: { enabled: true, handle: "@Hoffman-HVAC-Demo", instructions: "Send to our business Venmo and put your invoice number in the note. We'll confirm when it arrives." },
  },
};

// Staff. First names only — the spec doesn't give surnames. Contact details are fictional
// demo addresses so nothing can reach a real inbox.
export const STAFF: StaffUser[] = [
  { id: "u-destiny", name: "Destiny", role: "owner", title: "Owner · office & invoicing", phone: "(803) 555-0101", email: "destiny@hoffman-demo.example", fieldWorker: false, receivesCrewNotices: false },
  { id: "u-jacob", name: "Jacob", role: "owner", title: "Owner · field & pricing", phone: "(803) 555-0102", email: "jacob@hoffman-demo.example", fieldWorker: true, receivesCrewNotices: true },
  { id: "u-jordan", name: "Jordan", role: "field", title: "Field technician", phone: "(803) 555-0103", email: "jordan@hoffman-demo.example", fieldWorker: true, receivesCrewNotices: false },
];

const c = (id: string, name: string, unit: string, dollars: number, kind: CatalogItem["kind"], taxable: boolean, description = "", archived = false): CatalogItem => ({
  id,
  name,
  description,
  unit,
  priceCents: Math.round(dollars * 100),
  kind,
  taxable,
  archived,
});

// Demo prices only. Jacob sets real prices.
export const CATALOG: CatalogItem[] = [
  c("cat-maint", "Maintenance visit (per system)", "system", 129, "service", false, "Inspection, cleaning and tune-up of one system"),
  c("cat-diag", "Diagnostic / service call", "visit", 89, "service", false, "Trip and diagnosis"),
  c("cat-labor", "Labor", "hour", 110, "service", false, "Additional labor"),
  c("cat-cap", "Run capacitor 45/5 µF", "each", 65, "material", true),
  c("cat-contactor", "Contactor, 1-pole 30A", "each", 48, "material", true),
  c("cat-igniter", "Hot surface igniter", "each", 78, "material", true),
  c("cat-flame", "Flame sensor", "each", 42, "material", true),
  c("cat-filter1625", "Pleated air filter 16×25×1", "each", 14, "material", true),
  c("cat-filter2025", "Pleated air filter 20×25×1", "each", 16, "material", true),
  c("cat-r410", "Refrigerant R-410A", "lb", 85, "material", true),
  c("cat-pump", "Condensate pump", "each", 165, "material", true),
  c("cat-float", "Float switch", "each", 38, "material", true),
  c("cat-tstat", "Thermostat, programmable", "each", 145, "material", true),
  c("cat-lineset", "Copper line set 3/8 × 3/4", "ft", 9.5, "material", true),
  c("cat-pvc", "PVC condensate line", "ft", 2.25, "material", true),
  c("cat-mastic", "Duct sealant mastic", "each", 18, "material", true),
  c("cat-tstat-basic", "Thermostat, basic non-programmable", "each", 59, "material", true, "Replaced by programmable model", true),
];
