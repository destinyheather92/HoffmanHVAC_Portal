# From demo to production

The demo already keeps the business rules separate from the screens, so the production phase adds infrastructure around them rather than rewriting them. Nothing here is built yet, and no accounts are connected.

## How the code moves

| Demo piece | Production |
|---|---|
| `src/domain/*` (scheduling, agreements, billing, reminders, time clock, permissions) | Runs unchanged on the server (Node/TypeScript) as the single source of the rules |
| `src/data/actions/*` (pure state changes) | One API endpoint per action, operating on the database in a transaction |
| `portalView` / `fieldJobView` projections | The *only* shapes the API returns to customers and field staff |
| Stripe Checkout (`server/stripe.ts`): the server creates the session and confirms the result with Stripe | Same service behind sign-in, plus a signed webhook handler (`checkout.session.completed`, `async_payment_succeeded/failed`) writing straight to the ledger, with the same event-ID de-duplication |
| QuickBooks sync (`src/domain/accounting.ts` + `src/integrations/quickbooks.ts`), run from the open browser | The same planner and runner on the server, on a schedule and after each change. The `QuickBooksTransport` calls the QuickBooks service directly; tokens move from the token file to encrypted database storage |
| `planReminders` / `syncReminders` / `runDueReminders` | A scheduled server job plus email and SMS providers |
| Browser storage (records + IndexedDB photos) | Postgres (or similar) with backups, plus private object storage for photos |
| Screens using `useDemo()` | Same screens, calling the API instead of the local store |

## Workstreams

1. **Sign-in and secure customer links.** Staff accounts for Destiny, Jacob and Jordan (passwordless email or phone codes fit the "no training" goal). Customer portal links become signed, expiring, revocable tokens tied to one customer. Re-sending a link issues a new token.
2. **Server-enforced access.** Every request is checked against the role/capability table and customer ownership. Photo files are served through short-lived signed URLs only after the same check. Field staff never receive prices, invoices or other workers' time, and the API never sends them.
3. **Durable data.** A hosted relational database with daily backups and point-in-time restore. Private photo storage with backups. An audit log for money, time corrections and agreement activation.
4. **Real payments.** Stripe Checkout is built and works in test mode ([INTEGRATIONS.md](INTEGRATIONS.md)). For live use: signed webhooks become the source of truth, a live restricted key, Stripe account activation and branding. Still to build: refunds through Stripe (recorded in the ledger and as QuickBooks refunds) and disputes. Venmo stays a manual-confirmation option unless a supported integration is chosen.
5. **QuickBooks Online.** Sync of customers, invoices, payments, Stripe fees and payouts is built and works against a sandbox. For live use: Intuit production keys (app assessment, privacy policy and EULA links, https redirect), the accountant's choices of products/services, accounts and sales tax, and a cutover start date.
6. **Email, SMS and reminders.** A transactional email provider (with the invoice PDF attached) and an SMS provider with opt-out handling. A server scheduler runs reminders on time, whether or not anyone has the app open. Delivery status comes back into the notification log.
7. **Dependable mobile location.** Browsers can't track a locked phone. This needs a mobile app (or a PWA with limits) with background-location permission prompts, battery-friendly sampling only while clocked in, and a **field trial** with Jacob and Jordan to tune the arrival radius and ambiguity handling before relying on it for job time.
8. **Staged Jobber migration** (below).

## Jobber migration plan

Check what Jobber's exports and API actually provide **before** promising a full transfer.

1. **Inventory.** List what Hoffman's Jobber account can export (CSV/API): clients, properties, contacts, service catalog, jobs, visits, quotes, invoices, payments, notes, attachments. Note anything that can't be exported.
2. **Import the foundations first:** customers → properties → contacts, then the **service and material catalog**. Keep each record's **Jobber ID** as a source identifier.
3. **Preview before writing.** Show the field mapping, flag likely duplicates (same person at several addresses should become one customer with several properties), and let Destiny approve or merge.
4. **Verify the live work:**
   - active jobs and upcoming visits
   - outstanding balances and deposits already collected
   - maintenance agreements: paid term, anchor date, remaining visits
   - equipment and warranty details
   - documents and photos
   - past history
5. **Reconcile a sample.** Pick several customers (including one with multiple properties, one with an agreement and one with an open balance) and compare totals and next visits side by side with Jobber.
6. **Switch over** at a quiet time: freeze Jobber edits, run the final delta import, re-check balances, then send portal links. **Turn off Jobber's QuickBooks sync**, then connect the app to QuickBooks with the **sync start date = switch-over day**, so invoices Jobber already sent to QuickBooks aren't duplicated. Keep Jobber read-only until the first billing cycle reconciles.

## Before go-live checklist

- Close the open decisions in [ASSUMPTIONS.md](ASSUMPTIONS.md): holidays, agenda time, reminder wording and preferences, renewal anchor, tax, Venmo, and the QuickBooks setup.
- Enter the real catalog prices, business Venmo handle, and tax setting.
- Run the automated checks against the server version of the rules, plus an end-to-end test against a staging environment.
- Have Jacob and Jordan use the field screens for a week alongside Jobber.
