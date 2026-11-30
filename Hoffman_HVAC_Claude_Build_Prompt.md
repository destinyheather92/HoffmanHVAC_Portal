# Hoffman HVAC — Claude build prompt

Act as a senior software developer and product designer. Build a complete, usable demo of a custom operations app for Hoffman HVAC. This specification records the business owner's decisions. Honor the workflows below and label any additional implementation assumptions.

## Purpose and scope

Hoffman HVAC is a small business currently paying about $198/month for Jobber. Destiny is building this app for free, tailored to this company's work. This is one company's app, not a SaaS platform: do not add subscriptions, company onboarding, tenant management, or unnecessary enterprise features.

Create a separate HVAC app. Reuse useful components or patterns from the construction prototype only if its source is actually available. Inspect available files and repository instructions first; do not assume a repository path or claim to have inspected/reused unavailable code. Keep the construction app and its database independent and untouched.

Build a DEMO FIRST so Jacob can try the workflows and request changes. Do not import real Jobber data, connect live services, send real messages, charge money, or track real employees in this phase. The demo should work end to end with fictional data and clearly labeled simulated integrations. Explain the short path from the demo to production without implementing all production infrastructure now.

The guiding product requirement is simplicity: obvious actions, little typing, no repeated entry of customer/property information, and no training needed for routine work. Optimize field use on phones and invoicing/scheduling on a larger screen. Do not turn this into a crowded dashboard.

## People and access

- Destiny: full owner access, handles invoicing and office tasks.
- Jacob: full owner access, works in the field, sets prices.
- Jordan: field access to crew jobs, relevant customer contact/property information, clock in/out, his own daily/weekly time, job photos, and materials/quantities. Hide prices, invoices, customer financials, other workers' timesheets, and owner settings.
- Customers: a private portal accessed through a secure link sent by email/text; no password required. Each customer sees only their own profile, properties, equipment/service history suitable for customer viewing, appointments, quotes, invoices/payments, shared photos, and portal conversations. Never expose private team notes or employee location/time data.

Jacob and Jordan normally work together. Use one shared crew schedule and put its jobs in Jordan's permitted workload automatically. Do not require selecting workers on every job. Keep individual time records so their hours remain separate.

For the demo, a clearly labeled role/customer switcher is fine. It demonstrates the intended access rules, not real authentication. Production must enforce staff permissions and customer ownership on the server, including files and portal links.

## Main screens and navigation

Organize around Today, Schedule, Customers, and Billing; keep Messages and Time easy to reach in the appropriate roles. Use the simplest navigation that supports the tasks, with secondary settings out of the main workflow.

Field Today view: current clock-in status, current/nearby job, next appointment, customer contact, address/directions, job notes, materials, camera/upload, and completion action. Owner view also surfaces jobs ready to invoice, deposits awaiting payment, and upcoming reminders. Jordan sees his permitted actions only.

Use a clear job detail page that connects the customer, property, work description, appointment, materials, photos, quote/invoice, messages, and recorded time. Opening related records must not require searching for the customer again. Use plain language and large phone-friendly controls.

Suggested visual starting point, not a newly confirmed branding requirement: restrained navy/orange accents for Hoffman HVAC, readable light backgrounds, clear status labels. Use existing brand assets if supplied; otherwise use an editable text logo. Prioritize usability over decorative charts.

## Customer, property, and equipment records

A customer can own multiple properties. Keep billing contact information separate from service addresses. Selecting an existing customer/property prepopulates its relevant information everywhere else.

Each property supports contact/access details and private team notes such as gate codes, pets, and access instructions. Private notes must never appear on a customer invoice, PDF, or portal page.

Equipment records belong to the property: system type/name, manufacturer/brand, model, serial number, installation date, warranty start/end dates when known, and warranty notes/documents. Link an installed system to its installation job and later service visits. Equipment history matters for warranty work. Do not invent warranty coverage or derive a manufacturer warranty from an assumed duration.

Customer/property history should show prior work, appointments, agreements, invoices, and selected photos in context. Do not duplicate customers just because they have multiple addresses.

## Scheduling rules

- Add an appointment by choosing customer/property, describing what needs doing, selecting date/exact time, and entering duration. No mandatory worker assignment.
- Support maintenance, repair/service call, and installation work. Owners can block unavailable time and add conflict notes.
- Automatic scheduling uses Monday–Friday, 9 AM–3 PM, America/New_York time. Proposed default: automatic visits must finish by 3 PM. Jacob can manually extend availability through 5 PM for exceptions.
- Reserve one hour PER SYSTEM for a maintenance visit: two systems take two hours.
- Leave a 30-minute gap between separate appointments. No automatic lunch block. Treat multi-system work at the same property as one visit of the appropriate length.
- Find the next open slot that fits the whole visit, the gap, existing work, and closed dates. Do not silently double-book or move another appointment.
- Skip weekends and configured holidays/closed dates. Include an editable closed-date list; sample demo closures must be labeled as sample settings. The exact holiday policy has not been supplied.
- When no slot fits, show Needs scheduling with a clear explanation. Never split a long visit, book after hours, or override a conflict without an explicit owner action.
- Let owners reschedule existing visits without reentering customer, property, or agreement details. Show conflict warnings and notes.
- Store an exact appointment time. Messaging can separately communicate an arrival window or a delay without silently changing that appointment.

## Annual maintenance agreements: single-entry workflow

Price is $260 PER SYSTEM PER YEAR, paid annually upfront, covering TWO maintenance visits. For example, two systems cost $520/year and each of the two visits reserves two hours.

Workflow: select customer/property and covered systems once → calculate agreement price → create/send payment request or record payment → after confirmed full payment, activate the agreement and automatically create its two visits. The first visit is due six calendar months after purchase; the second is due twelve calendar months after purchase. Do not add an immediate visit by default.

For the demo, use the confirmed purchase/payment date as the original purchase anchor. Calculate both target dates from that original anchor. Adjust each visit forward to the next available working slot if necessary. Moving the first visit must not shift the second visit's original target. Use calendar-month arithmetic with month-end handling, not 180-day arithmetic.

Only confirmed full payment activates a maintenance agreement. A sent invoice, customer approval, partial payment, pending payment, or checkout redirect alone must not create paid visits. Owner-confirmed manual payment can satisfy this requirement.

Activation must be repeat-safe: revisiting an agreement, editing an invoice, or receiving the same payment event again must not create duplicate agreements or visits. Tie each included visit to the agreement term and visit number. Editing customer information should update shared information without recreating work.

Send renewal reminders 30 days before expiration. Schedule the next term's visits only after renewal payment. Preserve outstanding visits from the already-paid term even if the customer does not renew, including a final visit moved past the anniversary because of availability. Do not accidentally remove or duplicate that last visit.

Early versus late renewal anchoring is not yet decided. For the demo, clearly label the proposed rule: an early renewal starts at the existing term's annual anniversary; a late renewal starts at the new confirmed payment date. Keep this rule isolated and configurable for review before production. Do not charge a renewal automatically.

## Repairs, installation quotes, and invoices

### Repairs/service calls

Jacob talks to the customer and sets the price. He records Customer approved onsite, including when and who recorded it. No customer signature is required. Create the connected draft invoice without retyping details. Repair invoices are due immediately on completion/issue.

### Installations

Jacob creates a job-specific quote. Quotes are valid for 30 days from issue, with the expiration shown explicitly. Customers tap Approve in their portal; no signature required. Record the approved quote version, amount, and time. Expired quotes must be reissued by an owner before approval; do not silently extend their validity. Material changes to an approved price/scope should not overwrite the customer's approved version unnoticed.

Allow a required deposit expressed as a percentage or a dollar amount. After approval, the customer can pay that deposit. Prevent starting the installation until the required deposit is confirmed paid, whether online or manually recorded. Scheduling an installation is separate from starting work; clearly show Deposit pending on a scheduled job if necessary.

After job completion, the balance is due. Apply the deposit to the same job/invoice balance; never bill it twice. Display total, deposits/other payments, and amount remaining clearly. Use precise currency calculations and a payment ledger rather than a single editable Paid checkbox.

### Completion and review

Marking a job complete sends it to Ready to invoice for Destiny or Jacob. Review prices/materials and select customer-facing photos, then explicitly send the invoice. Completion must not automatically email an unreviewed invoice. Jacob can review and send from the field too.

Show draft, sent/unpaid, partially paid, paid, and overdue states as appropriate. Owners can download an actual invoice PDF. In production, email the PDF attachment plus a portal/payment link; in the demo, show a simulated email with that downloadable PDF attached. Include business/customer information, invoice number/date, service address, work/line items, totals, payment history/deposit credit, balance, and selected photos in the invoice or a clearly associated completion-photo appendix.

Tax treatment has not been specified. Keep tax configurable; use an explicitly labeled demo rate rather than guessing a legally correct rate or adding production tax rules.

## Payments

Plan a provider-hosted payment integration such as Stripe for live card payments, with eligible Cash App Pay support. Never collect or store raw card numbers in this application. Venmo is a separate payment option: do not assume the chosen card processor includes it. For the initial design, support an owner-configured business Venmo link/details and manual confirmation; label this proposed integration choice for review.

Owners can record payments by cash, check, Venmo, Cash App, or another external method. Require check number for checks. Record method, amount, date, reference where appropriate, and who confirmed receipt. Jacob must be able to do this from the job/invoice screen. External payment entry records receipt; it must not pretend to initiate a charge.

Demo checkout simulates success, pending, and failure and updates balances only on confirmed success. Do not make real charges. Keep payment processing behind an interface for a later live integration, whose server-verified payment events must be the source of truth. Handle repeated events without duplicate payments or scheduling.

## Materials, service catalog, and photos

Owners manage a catalog of materials/services with description, unit, and selling price; add/edit/remove/archive items. Preserve descriptions and prices already captured on historical documents when a catalog item changes or is removed.

Jordan selects materials and quantities on jobs without seeing prices. Materials flow into a draft invoice for owner review. Do not silently send it, duplicate items, or increase an already approved fixed quote. Owners choose what is billable versus included.

Upload photos throughout the job, tied to the correct property/job, with optional captions and a simple stage such as Before/During/After. Keep photos internal unless an owner selects them to share with the customer or attach to the final invoice. The same upload should be reused; do not require uploading it again at completion. Make upload, preview, selection, and PDF inclusion actually usable in the demo.

## Portal messaging and reminders

Customer conversations take place INSIDE the private client portal and are visible to Destiny/Jacob inside the app, connected to the customer/property/job. Customers should not need to explain their address again in each conversation. Show conversation history and unread indicators.

Email and SMS are notification/delivery channels. A new-message notification links to the portal conversation. Do not silently substitute two-way SMS conversations for the requested portal workflow. Quotes/invoices can be delivered by email/text links; invoices also have emailed PDFs.

Required reminder events:

| Event | Timing | Recipients |
| --- | --- | --- |
| Customer appointment, of any service type | 24 hours before | Jacob and customer |
| Repair/service call or installation | Additional reminder one hour before | Jacob and customer |
| Maintenance agreement renewal | 30 days before expiration | Customer and Jacob; timing of Jacob's renewal notice is a proposed useful default |
| Quote expiration | Three days before expiration | Jacob and customer |
| Daily agenda | Each workday morning; proposed configurable default 7 AM | Jacob |
| New portal message | When sent | Other participant/owner inbox, without echoing their own message |

Use email and text for customer and Jacob reminders, with preferences/settings for later adjustment. One-hour maintenance reminders were not specifically requested; the required maintenance reminder is 24 hours. Internal blocks are not customer appointments: include them in the agenda/conflict checks without sending a customer notice.

Cancel or update pending reminders when an appointment is canceled/rescheduled or a quote is approved/reissued. Suppress renewal reminders after that term has been renewed. Avoid duplicate reminders. For appointments booked less than 24 hours ahead, send a confirmation instead of an overdue reminder; label this as a proposed default.

The browser-only demo needs a visible simulation clock or Run due reminders action and a notification log showing intended channel, recipient, content, and status. Do not claim a browser-only simulation will deliver scheduled notifications while closed. Real scheduled jobs and delivery providers belong to the production phase.

## Workday, job time, and location

Clock in/out for the workday. NO break button. Jordan sees his own daily/weekly hours; owners can review/correct entries, including forgotten clock-outs, retaining who changed what and why. Do not allow duplicate open shifts or overlapping job timers for one person. Persist running start timestamps so refreshing does not reset time.

While clocked in, the intended live experience shows owners employee locations and automatically associates time at a job address with that job. Bring the matching job's address, contacts, and relevant information forward without a search. Provide a manual correction/selection when GPS is unavailable, imprecise, or matches multiple jobs. Label location freshness and never present stale location as live.

Track paid workday time separately from job-attributed time; driving/between-job time remains in the workday total. Ending a job timer or leaving a property must not automatically clock the employee out. Stop location collection when clocked out.

For this demo, simulate employee movement, arrivals/departures, current job selection, and independent Jacob/Jordan time records. Include ambiguous/unavailable location examples. Do not promise reliable continuous background/locked-phone GPS from a basic browser demo. Production mobile/background location, permission handling, and a trial of matching behavior are separate implementation work.

## Demo data and architecture

Use fictional customers, multiple properties for at least one customer, equipment/warranty examples, and plausible HVAC work. Include paid/unpaid agreements, a two-system agreement, a deposit-pending installation, an approved/partially paid installation, a repair ready to invoice, an expiring quote, an unavailable date, and existing schedule conflicts.

Keep demo data persistent in this browser with a Reset demo action and no production database connection. Use appropriate browser storage for structured records and photos; surface storage failures rather than silently losing changes. Explain that different browsers do not share this demo's data. Do not import his real business data into it.

Use the existing useful stack if available, or select a straightforward TypeScript web stack and explain the choice briefly. Keep scheduling, agreement calculations, invoice balances, reminder generation, and permission rules separate from UI components so they can be reused behind a production backend. Avoid premature infrastructure and arbitrary framework/version assumptions.

Use a few clear domain entities: users/roles, customers, properties, systems, jobs, visits, agreement terms, quotes, invoices/payments, materials, photos, shifts/job time, conversations/messages, and reminders. Maintain IDs/references instead of copying customer data across screens. Snapshot commercial terms on issued/approved documents where appropriate.

## Acceptance scenarios

Demonstrate these actual workflows, with meaningful automated checks for the date/scheduling, payment, and permission rules:

1. Create a customer with two properties; create equipment at each. Scheduling and billing use the selected property's information without reentry.
2. Purchase a two-system agreement for $520. Full confirmed payment creates exactly two two-hour visits at six/twelve calendar months, with the 30-minute spacing rule and closed dates honored. Repeat payment/activation events create no duplicates.
3. Move a visit that falls on a weekend/holiday/full day to the next fitting slot. Keep the second visit anchored to the original purchase. Exercise a month-end date and no-slot case.
4. Renew an agreement without deleting or duplicating its final included visit. Unpaid renewal creates no new term visits.
5. Approve a repair onsite, add materials/photos, complete it, review Ready to invoice, and download/send a simulated PDF invoice due immediately.
6. Send an installation quote, approve it as the customer, attempt to start before the deposit (blocked), pay the percentage/dollar deposit, start/complete work, and invoice only the remaining balance.
7. Record a check with its number and a cash payment; show the correct payment history/balance and owner recording it.
8. Upload several photos and share only selected ones. Internal photos/notes do not appear in the customer portal or invoice output.
9. Exchange portal messages, simulate email/text notifications, advance time to produce appointment/quote/renewal reminders, then reschedule/cancel and show stale reminders are suppressed.
10. Clock Jordan in, simulate arrival/departure, show job-specific time and his weekly total, handle a refresh/clock-out correction, and clock out without continuing simulated tracking.
11. In Jordan/customer views, demonstrate appropriate visibility and no exposure of financial/private records. Document that actual security awaits server enforcement in production.

Use targeted checks for consequential business logic, plus a walkthrough of the end-to-end demo. Do not spend effort on tests that merely duplicate component markup.

## Delivery and next phase

Implement the working demo rather than stopping at a visual mockup or feature list. Provide run instructions, a short walkthrough for Jacob/Destiny, validation results, and any limitations. Clearly distinguish working demo behavior from simulated external services.

Keep a short list of assumptions requiring review before production: holiday closures, final daily-agenda time, reminder wording/preferences, early/late renewal anchor, tax handling, and Venmo integration choice. These should not prevent building the demo with the labeled defaults above.

Outline the next phase separately: production staff authentication and secure customer-link sessions; server-enforced access; durable database and photo storage/backups; confirmed payments and refunds; email/SMS and scheduled reminders; dependable mobile location; and a staged Jobber migration. Plan customer/property/catalog imports first, then verify active work, outstanding balances/deposits, agreements and remaining visits, equipment, documents/photos, and history. Check actual export/API coverage before promising a full transfer. Preserve source identifiers, preview mappings and duplicates, and reconcile a sample before switching operations. Do not migrate or connect accounts during the demo build.

Start by inspecting available source, briefly state the implementation approach and any important deviations, then build and verify the demo. Make routine implementation decisions independently within this scope. Ask only for missing information that truly blocks the demo; do not repeatedly reopen decisions recorded here.
