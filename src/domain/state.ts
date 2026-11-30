// The whole app's records. In the demo this lives in browser storage; in production each list
// becomes a server table/collection and these shapes become the API contracts.

import type {
  AccountingState,
  Agreement,
  AgreementTerm,
  CatalogItem,
  CheckoutSession,
  ClosedDate,
  Conversation,
  Customer,
  HvacSystem,
  ID,
  Instant,
  Invoice,
  Job,
  JobTimeEntry,
  LocationState,
  Message,
  Notification,
  Payment,
  Photo,
  Property,
  Quote,
  Reminder,
  Session,
  Settings,
  Shift,
  StaffUser,
  TimeBlock,
  Visit,
} from "./types";

export interface ActivityEntry {
  id: ID;
  at: Instant;
  by: ID;
  text: string;
  refs: { customerId?: ID; jobId?: ID; invoiceId?: ID; quoteId?: ID; agreementId?: ID };
}

export interface AppState {
  version: number;
  seededAt: Instant;
  /** Demo clock: business "now" = real now + offset. */
  clockOffsetMs: number;
  session: Session;
  settings: Settings;
  closedDates: ClosedDate[];
  blocks: TimeBlock[];
  users: StaffUser[];
  customers: Customer[];
  properties: Property[];
  systems: HvacSystem[];
  catalog: CatalogItem[];
  jobs: Job[];
  visits: Visit[];
  quotes: Quote[];
  invoices: Invoice[];
  payments: Payment[];
  checkouts: CheckoutSession[];
  /** Provider event ids already applied (repeat-safe webhook handling). */
  processedEventIds: string[];
  agreements: Agreement[];
  terms: AgreementTerm[];
  photos: Photo[];
  shifts: Shift[];
  jobTime: JobTimeEntry[];
  locations: LocationState[];
  conversations: Conversation[];
  messages: Message[];
  reminders: Reminder[];
  notifications: Notification[];
  activity: ActivityEntry[];
  /** What has been copied to QuickBooks (a simulated company until a real one is connected). */
  accounting: AccountingState;
  counters: { job: number; invoice: number; quote: number; agreement: number };
}

export const byId = <T extends { id: ID }>(list: T[], id: ID | undefined): T | undefined => (id ? list.find((x) => x.id === id) : undefined);

export function mustGet<T extends { id: ID }>(list: T[], id: ID | undefined, what: string): T {
  const found = byId(list, id);
  if (!found) throw new Error(`${what} not found`);
  return found;
}
