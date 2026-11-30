# Decisions to review before production

The demo follows the recorded decisions in the specification. Where something wasn't decided, it uses a **labeled default** that's easy to change, shown in the app with a "Review before production" or "Sample" tag. None of these block the demo.

## Required review list

| # | Open decision | Demo default | Where to change it |
|---|---|---|---|
| 1 | **Holiday / closed dates** | Sample closures: New Year's Day, Memorial Day, July 4, Labor Day, Thanksgiving and the day after, Christmas Eve, Christmas Day, plus one "equipment training day". All marked *Sample*. | Settings → Schedule & closed dates |
| 2 | **Daily agenda time** | 7:00 AM each workday, to Jacob | Settings → Reminders |
| 3 | **Reminder wording and preferences** | Draft wording. Customers by email + text (per customer). Jacob by email + text. | Settings → Reminders; each customer record |
| 4 | **Early vs. late renewal anchor** | *Proposed:* paid on or before the anniversary → the new term starts at the anniversary. Paid after it → starts at the payment date. Isolated in one function, with two alternatives selectable. | Settings → Agreements (`renewalAnchor` in `src/domain/agreements.ts`) |
| 5 | **Tax handling** | One placeholder **demo rate of 5%** on lines marked taxable (materials and equipment by default; labor, services and agreements not taxable). Not a legal determination. Each quote/invoice keeps the rate it was created with. | Settings → Payments & tax; the taxable box per catalog item or line |
| 6 | **Venmo integration** | Separate from the card processor. The portal shows a business Venmo handle (placeholder `@Hoffman-HVAC-Demo`) and instructions; an owner records receipt manually. | Settings → Payments & tax |
| 7 | **QuickBooks setup** (with the accountant) | Which QuickBooks product/service each kind of line uses (labor/services, materials, agreements). A *Stripe Clearing* bank-type account for online payments, a *Stripe Fees* expense, payouts as transfers to checking. Cash/check/Venmo to Undeposited Funds. Sync start date = the day of connecting. | Settings → Integrations → Change setup |
| 8 | **Sales tax in QuickBooks** | The app's tax amount is sent with each invoice as an override, and any invoice whose QuickBooks total differs is flagged. How tax is really handled is still open (#5). | `invoicePayload` in `src/domain/accounting.ts` |

## Other defaults chosen while building

These are judgment calls within the spec. Each is one setting or one function.

**Scheduling**
- The 30-minute gap also applies around owner **time blocks**, not just between appointments, to leave travel time. Start times are rounded up to 15-minute steps.
- The next-slot search looks **120 days** ahead, then reports Needs scheduling.
- Moving a visit to a closed date isn't automatic. Adding a closed date that already has appointments shows them as **conflicts** to resolve.
- **Included agreement visits can't be canceled**, only moved to Needs scheduling, so a paid visit is never lost by accident.

**Agreements**
- An agreement visit completed with **no materials** closes as "covered by agreement" with no invoice. If materials were used, it goes to Ready to invoice for a decision.
- Covered systems can change only **before the first payment**. A price change applies to new agreements and renewals, not to terms already paid.
- A term "ends" on its anniversary (anchor + 12 calendar months). The renewal reminder goes at 9 AM, 30 days before. Jacob's copy goes at the same time.

**Quotes and invoices**
- A quote is valid **through the end of day 30** after issue. The expiration reminder goes at 9 AM, three days before.
- Editing a sent or approved quote creates a **new version**. The customer's approved version stays in effect until they approve the change.
- On jobs with an approved fixed price (onsite approval or approved quote), materials start as **"Included"**. Owners can switch any to billable, and the invoice warns if the total goes above what the customer approved.
- All invoices are **due on receipt** (due date = issue date). They're shown as **Overdue after 14 days** unpaid. This is a display setting, not a late fee.
- If a payment is recorded before an invoice was emailed, the invoice becomes "issued (not emailed)".
- Manual payments **can't exceed the balance**. Mistakes are fixed by **voiding** the entry with a reason; it stays in the ledger. Online payments would be refunded through the provider.
- Installations can't be **completed** before the deposit is paid, the same rule as starting them.

**Reminders**
- When booked less than 24 hours ahead, a **confirmation** is sent instead of the 24-hour reminder (spec-proposed default). The 1-hour reminder is skipped when booked less than an hour ahead.
- Reminders whose event has already passed are **skipped, not sent late**. The agenda covers today and the next workday.
- New portal messages notify both owners in the app's inbox, plus Jacob by his chosen channels. Customers are notified by email/text with a link back to the portal. The sender is never notified of their own message.

**Time and location**
- **Forgotten clock-out** = a shift still open from an earlier day. The worker can enter when they stopped; it's flagged for owner review.
- Starting a job while clocked in starts that person's job timer. Arriving at a job address starts it automatically. Leaving stops it. Neither clocks anyone out.
- A location counts as **live** if it's under 5 minutes old. Arrival matches a job within **150 m**. A fix less accurate than **100 m**, or one near two jobs, asks the worker to choose.

**Data and people**
- Staff are shown by first name only (surnames weren't given). Their emails and phones in the demo are fictional.
- A new customer is refused as a **duplicate** if the name *and* phone or email match an existing customer. Add another property instead.
- New addresses get a **simulated map point**; there's no geocoding in the demo.
- Catalog prices are **demo prices**. Jacob sets the real ones. Items used on past work are archived, not deleted, and history keeps its own copy.
- The business name, phone, email and address on invoices come from hoffmanhvacllc.com and can be edited in Settings.

**Stripe and QuickBooks**
- Customers choose the payment method on **Stripe's page**. The app offers cards (including Apple Pay and Google Pay) and, when switched on, Cash App Pay. Other Stripe methods are filtered out.
- An online payment is recorded only when the server has **confirmed it with Stripe**: on the return page, or by a check every minute for checkouts that didn't come back.
- **Customers go to QuickBooks only when needed** (their first synced invoice or payment). An existing QuickBooks customer with the same name and email is reused. Same name with a different email gets a new record named with the city.
- A payment on an invoice from **before the sync start date** goes in as a customer credit, with a reminder to apply it by hand in QuickBooks.
- **Deposits** go in as a customer credit and are applied automatically when the final invoice is issued.
- **Rejected records wait for a person** (Retry, or Handled in QuickBooks). Connection problems retry every 5 minutes.
- **Reset demo** keeps a connected QuickBooks company and its setup, but pauses sync and moves the start date to today, so the fresh sample data isn't pushed.
