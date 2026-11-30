// Domain entities for the Hoffman HVAC app.
//
// Conventions
// - Money is always integer cents (`Cents`). Never floats.
// - `LocalDate` ("YYYY-MM-DD") and `LocalDateTime` ("YYYY-MM-DDTHH:MM") are wall-clock values in the
//   business time zone (America/New_York). Appointments are stored this way: an exact local time.
// - `Instant` is an ISO-8601 UTC timestamp ("2026-11-18T14:05:00.000Z") for things that happened
//   (payments, clock-ins, messages, reminders).
// - Records reference each other by ID. Customer/property details are never copied onto jobs;
//   issued documents (quotes, invoices) snapshot only their commercial terms.

export type ID = string;
export type Cents = number;
export type LocalDate = string;
export type LocalDateTime = string;
export type Instant = string;

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------
export type StaffRole = "owner" | "field";

export interface StaffUser {
  id: ID;
  name: string;
  role: StaffRole;
  title: string;
  phone: string;
  email: string;
  /** Works in the field (has a clock and a location). Jacob and Jordan do; Destiny doesn't. */
  fieldWorker: boolean;
  /** Receives Jacob-style operational notices (reminders, daily agenda). */
  receivesCrewNotices: boolean;
}

export type Session = { kind: "staff"; userId: ID } | { kind: "customer"; customerId: ID };

// ---------------------------------------------------------------------------
// Customers, properties, equipment
// ---------------------------------------------------------------------------
export interface Address {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  zip: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Customer {
  id: ID;
  /** Display name: a person, a couple, or a business. */
  name: string;
  kind: "residential" | "commercial";
  billing: {
    contactName: string;
    email: string;
    phone: string;
    address: Address;
  };
  notify: { email: boolean; sms: boolean };
  /** Demo stand-in for a secure, single-customer portal link token. */
  portalToken: string;
  /** Private team note about the customer. Never shown to the customer. */
  teamNote?: string;
  createdAt: Instant;
}

export interface Property {
  id: ID;
  customerId: ID;
  label: string;
  address: Address;
  geo: GeoPoint;
  siteContact: { name: string; phone: string };
  /** Private team-only access details. Never on invoices, PDFs or portal pages. */
  team: {
    gateCode?: string;
    pets?: string;
    access?: string;
    notes?: string;
  };
  createdAt: Instant;
}

export type SystemType =
  | "Heat pump"
  | "Air conditioner"
  | "Gas furnace"
  | "Air handler"
  | "Ductless mini split"
  | "Package unit"
  | "Rooftop unit"
  | "Other";

export interface EquipmentDocument {
  id: ID;
  name: string;
  /** Optional photo/scan stored in the photo store. */
  photoId?: ID;
  addedAt: Instant;
}

export interface HvacSystem {
  id: ID;
  propertyId: ID;
  name: string;
  type: SystemType;
  brand: string;
  model: string;
  serial: string;
  installDate?: LocalDate;
  /** Only what is actually known. Never derived from an assumed warranty length. */
  warrantyStart?: LocalDate;
  warrantyEnd?: LocalDate;
  warrantyNotes?: string;
  documents: EquipmentDocument[];
  /** The installation job that put this system in, when Hoffman installed it. */
  installJobId?: ID;
  retired?: boolean;
  createdAt: Instant;
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------
export interface CatalogItem {
  id: ID;
  name: string;
  description: string;
  unit: string;
  priceCents: Cents;
  kind: "material" | "service";
  taxable: boolean;
  archived: boolean;
}

// ---------------------------------------------------------------------------
// Jobs and visits
// ---------------------------------------------------------------------------
export type JobKind = "maintenance" | "repair" | "installation";

export type JobStatus = "open" | "in-progress" | "completed" | "canceled";

/** Billing follow-up for a job after completion. */
export type JobBilling = "not-ready" | "ready" | "invoiced" | "covered" | "no-charge";

export interface JobMaterial {
  id: ID;
  catalogItemId?: ID;
  /** Snapshot of catalog description/unit/price when added. */
  name: string;
  unit: string;
  quantity: number;
  unitPriceCents: Cents;
  taxable: boolean;
  addedBy: ID;
  addedAt: Instant;
}

export interface OnsiteApproval {
  /** Who on the customer side approved (spoken approval, no signature). */
  approvedByName: string;
  amountCents: Cents;
  workDescription: string;
  recordedBy: ID;
  recordedAt: Instant;
}

export interface Job {
  id: ID;
  number: number;
  customerId: ID;
  propertyId: ID;
  kind: JobKind;
  title: string;
  description: string;
  systemIds: ID[];
  status: JobStatus;
  billing: JobBilling;
  /** Maintenance visits that belong to an agreement term. */
  agreement?: { agreementId: ID; termId: ID; visitNumber: number };
  quoteId?: ID;
  invoiceId?: ID;
  approval?: OnsiteApproval;
  materials: JobMaterial[];
  /** Private crew note for this job. */
  teamNote?: string;
  startedAt?: Instant;
  startedBy?: ID;
  completedAt?: Instant;
  completedBy?: ID;
  completionNote?: string;
  createdAt: Instant;
  createdBy: ID;
}

export type VisitStatus = "scheduled" | "needs-scheduling" | "completed" | "canceled";

export interface Visit {
  id: ID;
  jobId: ID;
  status: VisitStatus;
  /** Exact appointment start, business-local wall clock. */
  start?: LocalDateTime;
  durationMin: number;
  /** For agreement visits: the original due date (anchor + N months). Never moved by rescheduling. */
  targetDate?: LocalDate;
  /** When the current start time was set (drives "booked under 24h → confirmation"). */
  scheduledAt?: Instant;
  /** Why it needs scheduling, in plain language. */
  needsSchedulingReason?: string;
  /** Owner-entered note when an exception (conflict/after-hours) was approved, or any scheduling note. */
  conflictNote?: string;
  /** Owner explicitly approved booking over a conflict or outside automatic hours. */
  override?: { by: ID; at: Instant; reasons: string[] };
  /** Delay/arrival-window messages sent; never change `start`. */
  notices: { at: Instant; text: string; by: ID }[];
  canceledAt?: Instant;
  cancelReason?: string;
  history: { at: Instant; by: ID; text: string }[];
}

/** Owner-entered unavailable time. Not a customer appointment: no customer notices. */
export interface TimeBlock {
  id: ID;
  date: LocalDate;
  /** Omit for all-day. */
  start?: string;
  end?: string;
  note: string;
  createdBy: ID;
}

export interface ClosedDate {
  id: ID;
  date: LocalDate;
  label: string;
  /** Sample demo closure (Hoffman's real holiday policy hasn't been supplied). */
  sample: boolean;
}

// ---------------------------------------------------------------------------
// Line items, quotes, invoices, payments
// ---------------------------------------------------------------------------
export interface LineItem {
  id: ID;
  catalogItemId?: ID;
  description: string;
  unit: string;
  quantity: number;
  unitPriceCents: Cents;
  taxable: boolean;
  /** false = shown as included / no charge. */
  billable: boolean;
  source: "quote" | "approval" | "material" | "catalog" | "manual" | "agreement";
  jobMaterialId?: ID;
}

export type DepositRule = { type: "none" } | { type: "percent"; percent: number } | { type: "amount"; amountCents: Cents };

export interface QuoteVersion {
  version: number;
  lineItems: LineItem[];
  deposit: DepositRule;
  taxRatePct: number;
  notes: string;
  status: "draft" | "sent" | "approved" | "superseded";
  issuedOn?: LocalDate;
  /** Explicit expiration (issue date + validity days). Never silently extended. */
  expiresOn?: LocalDate;
  sentAt?: Instant;
  approvedAt?: Instant;
  approvedByName?: string;
  /** Snapshot of the approved total so later edits can't overwrite what the customer saw. */
  approvedTotalCents?: Cents;
  createdAt: Instant;
  createdBy: ID;
  supersededReason?: string;
}

export interface Quote {
  id: ID;
  number: string;
  jobId: ID;
  customerId: ID;
  propertyId: ID;
  title: string;
  versions: QuoteVersion[];
  createdAt: Instant;
}

export type InvoiceKind = "repair" | "installation" | "maintenance" | "agreement";

export interface Invoice {
  id: ID;
  number: string;
  kind: InvoiceKind;
  customerId: ID;
  propertyId: ID;
  jobId?: ID;
  agreementTermId?: ID;
  lineItems: LineItem[];
  taxRatePct: number;
  status: "draft" | "sent" | "void";
  issuedOn?: LocalDate;
  dueOn?: LocalDate;
  sentAt?: Instant;
  sentBy?: ID;
  /** Customer-facing note on the invoice. */
  note: string;
  createdAt: Instant;
  /** Set when materials changed after the invoice was sent (owner should review). */
  staleMaterials?: boolean;
}

export type PaymentMethod = "card" | "cash-app-pay" | "cash" | "check" | "venmo" | "cash-app" | "other";

export type PaymentTarget =
  | { kind: "invoice"; invoiceId: ID }
  | { kind: "deposit"; jobId: ID; quoteId: ID };

/** A confirmed payment in the ledger. Pending/failed checkouts never appear here. */
export interface Payment {
  id: ID;
  customerId: ID;
  target: PaymentTarget;
  amountCents: Cents;
  method: PaymentMethod;
  receivedOn: LocalDate;
  reference?: string;
  checkNumber?: string;
  source: "manual" | "online";
  /** Staff member who confirmed receipt (manual), or "system" for verified online payments. */
  recordedBy: ID;
  recordedAt: Instant;
  checkoutId?: ID;
  providerEventId?: string;
  /** Online payments: the card processor's own transaction IDs, for matching in Stripe and QuickBooks. */
  provider?: ProviderPaymentDetails;
  voided?: { by: ID; at: Instant; reason: string };
}

/**
 * What the card processor reported for an online payment. Never card numbers: only the
 * processor's own IDs, a display label like "Visa •••• 4242", and its fee.
 */
export interface ProviderPaymentDetails {
  provider: "stripe" | "simulated";
  /** false for Stripe test mode and for the simulation. */
  livemode: boolean;
  checkoutSessionId?: string;
  /** Stripe PaymentIntent (pi_…): what you search for in the Stripe Dashboard. */
  paymentIntentId?: string;
  /** Stripe Charge (ch_…). */
  chargeId?: string;
  methodLabel?: string;
  /** Processor fee withheld from this payment. */
  feeCents?: Cents;
  receiptUrl?: string;
}

export interface CheckoutSession {
  id: ID;
  customerId: ID;
  target: PaymentTarget;
  amountCents: Cents;
  status: "open" | "pending" | "succeeded" | "failed";
  method?: "card" | "cash-app-pay";
  createdAt: Instant;
  updatedAt: Instant;
  failureReason?: string;
  /** Set when the checkout runs on Stripe's hosted page (not the simulation). */
  provider?: { name: "stripe"; sessionId: string; livemode: boolean };
  /** Provider events received for this checkout (kept so the demo can replay one). */
  events: PaymentEvent[];
}

/** A payment-provider event (simulated, or built from a checkout the server verified with Stripe). */
export interface PaymentEvent {
  id: string;
  type: "payment.succeeded" | "payment.pending" | "payment.failed";
  checkoutId: ID;
  amountCents: Cents;
  method: "card" | "cash-app-pay";
  occurredAt: Instant;
  failureReason?: string;
  provider?: ProviderPaymentDetails;
}

// ---------------------------------------------------------------------------
// Accounting sync (QuickBooks Online)
// ---------------------------------------------------------------------------
/** A QuickBooks list entry (item or account) chosen during setup. */
export interface QboRef {
  id: string;
  name: string;
}

export type SyncRecordKind = "customer" | "invoice" | "payment" | "fee" | "payout";

export interface AccountingSetup {
  /** Send changes automatically. */
  enabled: boolean;
  /**
   * Only invoices issued and payments received on or after this date are sent. History that is
   * already in QuickBooks (from Jobber or entered by hand) is never duplicated.
   */
  startDate: LocalDate;
  /** QuickBooks products/services used on invoice lines. Materials and agreements fall back to `service`. */
  items: { service?: QboRef; material?: QboRef; agreement?: QboRef };
  /**
   * Stripe bookkeeping. Without `stripeClearing`, online payments go to Undeposited Funds and fees
   * and payouts aren't recorded.
   */
  accounts: { stripeClearing?: QboRef; stripeFees?: QboRef; payoutBank?: QboRef };
}

/** One app record's copy in QuickBooks. */
export interface SyncLink {
  remoteId: string;
  syncToken: string;
  /** Fingerprint of what was last sent. A different fingerprint means QuickBooks needs an update. */
  hash: string;
  syncedAt: Instant;
  label: string;
  voided?: boolean;
  /** An owner marked it as handled in QuickBooks by hand; it is never sent. */
  skipped?: boolean;
  /** Linked to a customer that already existed in QuickBooks instead of creating a duplicate. */
  matchedExisting?: boolean;
}

export interface SyncIssue {
  key: string;
  label: string;
  message: string;
  /** error: the record wasn't sent. check: it was sent, but someone should look at it. */
  kind: "error" | "check";
  at: Instant;
  attempts: number;
  /** Connection problems are retried automatically after this time; record problems wait for a person. */
  retryAt?: Instant;
}

export interface SyncLogEntry {
  id: ID;
  at: Instant;
  key: string;
  label: string;
  outcome: "created" | "updated" | "voided" | "linked" | "failed" | "skipped";
  remoteId?: string;
  message?: string;
}

export interface StripePayout {
  id: string;
  amountCents: Cents;
  arrivalDate: LocalDate;
  livemode: boolean;
}

export interface AccountingState {
  /** The QuickBooks company these links belong to: "simulated", or the company's realm ID. */
  companyId: string;
  companyName: string;
  environment: "simulated" | "sandbox" | "production";
  setup: AccountingSetup;
  /** Keyed "customer:<id>", "invoice:<id>", "payment:<id>", "fee:<paymentId>", "payout:<po_id>". */
  links: Record<string, SyncLink>;
  issues: SyncIssue[];
  log: SyncLogEntry[];
  payouts: StripePayout[];
  lastRunAt?: Instant;
}

// ---------------------------------------------------------------------------
// Maintenance agreements
// ---------------------------------------------------------------------------
export type TermStatus = "awaiting-payment" | "active" | "ended" | "canceled";

export interface AgreementTerm {
  id: ID;
  agreementId: ID;
  termNumber: number;
  systemIds: ID[];
  pricePerSystemCents: Cents;
  priceCents: Cents;
  invoiceId: ID;
  status: TermStatus;
  /** The date both visit targets are calculated from (purchase/payment date or renewal anchor). */
  anchorDate?: LocalDate;
  startDate?: LocalDate;
  /** Expiration: anchor + 12 calendar months. */
  endDate?: LocalDate;
  paidOn?: LocalDate;
  activatedAt?: Instant;
  /** Which renewal rule produced the anchor (kept for review). */
  anchorRule?: string;
  renewsTermId?: ID;
  createdAt: Instant;
}

export interface Agreement {
  id: ID;
  number: string;
  customerId: ID;
  propertyId: ID;
  systemIds: ID[];
  createdAt: Instant;
  createdBy: ID;
  canceledAt?: Instant;
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------
export type PhotoStage = "before" | "during" | "after" | "other";

export interface Photo {
  id: ID;
  customerId: ID;
  propertyId: ID;
  jobId?: ID;
  systemId?: ID;
  caption: string;
  stage: PhotoStage;
  /** Owner chose to show it in the customer portal. */
  shared: boolean;
  /** Owner chose to attach it to the job's invoice / completion appendix. */
  onInvoice: boolean;
  uploadedBy: ID;
  uploadedAt: Instant;
  width: number;
  height: number;
  bytes: number;
  /** Built-in sample image drawn by the demo (no upload). */
  sample?: { scene: "condenser" | "furnace" | "thermostat" | "ductwork" | "minisplit" | "rooftop" | "capacitor" | "filter"; tone: number };
}

// ---------------------------------------------------------------------------
// Time & location
// ---------------------------------------------------------------------------
export interface TimeEdit {
  at: Instant;
  by: ID;
  field: "start" | "end" | "job";
  from?: string;
  to?: string;
  reason: string;
}

export interface Shift {
  id: ID;
  userId: ID;
  startAt: Instant;
  endAt?: Instant;
  edits: TimeEdit[];
  /** Flagged for owner review (e.g. employee entered a forgotten clock-out). */
  needsReview?: string;
}

export interface JobTimeEntry {
  id: ID;
  userId: ID;
  shiftId: ID;
  jobId: ID;
  startAt: Instant;
  endAt?: Instant;
  source: "location" | "manual";
  edits: TimeEdit[];
}

export interface LocationFix {
  at: Instant;
  lat: number;
  lng: number;
  accuracyM: number;
}

export interface LocationState {
  userId: ID;
  /** Collected only while clocked in. */
  last?: LocationFix;
  unavailableSince?: Instant;
  /** Arrival that matched several jobs: waiting for the worker to choose. */
  pendingChoice?: { at: Instant; jobIds: ID[]; reason: string };
}

// ---------------------------------------------------------------------------
// Messages & notifications
// ---------------------------------------------------------------------------
export interface Conversation {
  id: ID;
  customerId: ID;
  propertyId?: ID;
  jobId?: ID;
  subject: string;
  createdAt: Instant;
  lastMessageAt: Instant;
  /** Per-reader last-read time: staff user ids and "customer". */
  readAt: Record<string, Instant>;
}

export interface Message {
  id: ID;
  conversationId: ID;
  author: { kind: "staff"; userId: ID } | { kind: "customer"; customerId: ID };
  body: string;
  at: Instant;
}

export type ReminderKind =
  | "appointment-24h"
  | "appointment-1h"
  | "appointment-confirmation"
  | "renewal-30d"
  | "quote-expiring"
  | "daily-agenda";

export interface Recipient {
  kind: "customer" | "staff";
  id: ID;
  name: string;
}

export interface Reminder {
  id: ID;
  /** Deterministic key: one reminder per event occurrence (prevents duplicates). */
  key: string;
  kind: ReminderKind;
  dueAt: Instant;
  status: "pending" | "sent" | "canceled" | "skipped";
  recipients: Recipient[];
  subject: string;
  body: string;
  link?: string;
  refs: { visitId?: ID; jobId?: ID; quoteId?: ID; termId?: ID; customerId?: ID; date?: LocalDate };
  createdAt: Instant;
  resolvedAt?: Instant;
  reason?: string;
}

export type NotificationKind =
  | ReminderKind
  | "portal-message"
  | "invoice"
  | "quote"
  | "payment-request"
  | "deposit-request"
  | "portal-link"
  | "receipt"
  | "delay-notice";

/** One simulated delivery (one recipient × one channel). Nothing is actually sent in the demo. */
export interface Notification {
  id: ID;
  kind: NotificationKind;
  channel: "email" | "sms" | "in-app";
  to: { name: string; address: string; kind: "customer" | "staff"; id: ID };
  subject: string;
  body: string;
  link?: string;
  attachment?: { name: string; invoiceId: ID };
  reminderId?: ID;
  at: Instant;
  status: "simulated";
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export type RenewalAnchorRule = "proposed" | "always-anniversary" | "always-payment-date";

export interface Settings {
  business: {
    name: string;
    phone: string;
    email: string;
    address: Address;
    website: string;
    tagline: string;
  };
  schedule: {
    timeZone: string;
    workDays: number[];
    autoStart: string;
    autoEnd: string;
    extendedEnd: string;
    gapMin: number;
    minutesPerSystem: number;
    searchDays: number;
  };
  agreements: {
    pricePerSystemCents: Cents;
    visitMonths: number[];
    renewalReminderDays: number;
    renewalAnchorRule: RenewalAnchorRule;
  };
  quotes: { validDays: number; expiryReminderDays: number };
  /** Invoices are due on receipt; shown as Overdue after this many unpaid days (proposed default). */
  invoices: { overdueAfterDays: number };
  tax: { enabled: boolean; ratePct: number; label: string };
  reminders: {
    agendaTime: string;
    appointmentHoursBefore: number;
    serviceExtraHoursBefore: number;
    confirmWhenUnder24h: boolean;
    jacobChannels: { email: boolean; sms: boolean };
  };
  payments: {
    cardProvider: string;
    cashAppPay: boolean;
    venmo: { enabled: boolean; handle: string; instructions: string };
  };
}
