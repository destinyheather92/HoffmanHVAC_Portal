# Hoffman HVAC — operations app (demo)

A working demo of a custom operations app for Hoffman HVAC: scheduling, customers and equipment, maintenance agreements, repairs, installation quotes, invoices and payments, photos, portal messaging, reminders, and the crew's workday time.

**Demo first.** Everything runs in the browser with fictional data. Email, text and GPS are **simulated** and clearly labeled. Nothing connects to Jobber, sends a real message, or tracks a real phone.

**Stripe and QuickBooks can be connected** in test mode (Stripe test keys, a QuickBooks sandbox) through a small integration server that runs inside `npm run dev`. With no keys, card checkout and the QuickBooks copy are simulated, so the demo still shows the workflow. See [INTEGRATIONS.md](INTEGRATIONS.md).

- **For Jacob and Destiny:** [WALKTHROUGH.md](WALKTHROUGH.md), a short tour of each workflow to try.
- **Decisions still open:** [ASSUMPTIONS.md](ASSUMPTIONS.md), the labeled defaults to review before production.
- **Connecting Stripe and QuickBooks:** [INTEGRATIONS.md](INTEGRATIONS.md), what accounts you need and how to connect them.
- **Going live:** [NEXT_PHASE.md](NEXT_PHASE.md), the path from this demo to production, including the Jobber migration.
- **Original specification:** [Hoffman_HVAC_Claude_Build_Prompt.md](Hoffman_HVAC_Claude_Build_Prompt.md).

---

## Run it

Requires Node.js 20 or newer (built and tested on Node 24).

```bash
npm install
npm run dev            # open http://localhost:5173
```

Other commands:

```bash
npm test               # 90 automated checks: business rules, acceptance scenarios, QuickBooks sync, Stripe results, invoice PDF content
npm run build          # typecheck + production build into dist/
npm run preview        # serve the build at http://localhost:4173
npm run walkthrough    # with `npm run preview` running: drives the app in Chrome through all 11 scenarios
```

The production build is a static site (`dist/`). It deploys to Netlify (`public/_redirects`) or Vercel (`vercel.json`) as-is. No server or database is needed for the demo. A static deploy has no integration server, so Stripe and QuickBooks stay simulated there. `npm run dev` and `npm run preview` include the integration server, which reads keys from `.env` (copy `.env.example`).

### Using the demo

- **Viewing as** (top right) switches between Destiny, Jacob, Jordan and any customer's portal. It *demonstrates* each person's access. It is not a login.
- **Demo controls** (top banner) move the simulation clock forward, run due reminders, simulate GPS arrival/departure, resolve or replay payment-provider events, list the workflows to try, and **Reset demo**.
- **Notification log** (from Demo controls) shows every email, text and inbox notice the app *would* send: channel, recipient, content, and status (sent, pending, canceled, skipped, with the reason).
- Data is saved in **this browser only** (records in `localStorage`, photos in IndexedDB). Another browser or device starts its own separate demo. If storage is full or blocked, the app says so instead of silently losing changes.
- An untouched demo regenerates around today's date each day. Once you've changed something, your changes are kept until you press Reset demo.

## What's real and what's simulated

| Working in the demo | Simulated (labeled) | Production phase |
|---|---|---|
| Scheduling rules, conflict checks, Needs scheduling | — | Same rules, on the server |
| Agreement pricing, activation, visit creation, renewal | — | Same rules, on the server |
| Quotes with 30-day expiry, versions, customer approval | — | Same |
| Invoices, ledger balances, deposit credit, real PDF download | Email delivery of the PDF | Email/SMS provider |
| Manual payments (cash, check #, Venmo, Cash App, other) | — | Same |
| Online payments: **Stripe Checkout** with a Stripe key (test mode). Stripe's payment ID, charge ID, card and fee are saved on the payment | Without a key: stand-in checkout (success / pending / failure) | Live keys + signed webhooks on the shared server |
| **QuickBooks Online sync** with Intuit keys (sandbox): customers, invoices, payments, Stripe fees and payouts, with Needs attention | Without keys: a simulated QuickBooks company | Production keys; sync runs on the server on a schedule |
| Photos: upload, stages, sharing, invoice appendix | — | Cloud photo storage with access control |
| Portal: quotes, invoices, payments, messages, equipment | Secure link = demo token; role switcher | Signed, expiring customer links; staff sign-in |
| Reminders: planned, de-duplicated, canceled when stale | Delivery; runs only while the page is open | Server scheduler + email/SMS provider |
| Clock in/out, job time, corrections with audit trail | GPS fixes (arrive, leave, imprecise, unavailable) | Mobile app background location + field trial |

## Brand

Logo, colors and type follow [hoffmanhvacllc.com](https://hoffmanhvacllc.com): the site's logo (`public/brand/hoffman-logo.png`) and favicon, navy `#0a1a2c`, orange `#f26a1b` / ember `#b84808`, warm paper backgrounds, and Barlow / Barlow Condensed type. Buttons use the ember shade because white text on the bright orange is too low-contrast to read comfortably. The bright orange is used for accents. Business name, phone, email and address on invoices come from the website and can be edited in Settings.

## Stack and what was reused

The construction prototype at `Desktop/Capstone` (React 19, Vite 7, React Router 7, Vitest, Font Awesome) was inspected and **left untouched**; nothing in it, or its database, was modified. This is a separate project with its own storage key, so the two apps' demo data never mix.

**Reused** (adapted and ported to TypeScript):

- **Design system:** the `Button`, `Chip`, `Panel`, `Modal` (native `<dialog>`), `Tabs`, `Field`, `Segmented`, `Switch` and `Toast` components, and the token-based theme stylesheet, re-tokened to Hoffman's palette. See `src/ui/`.
- **Demo architecture:** pure business rules → pure actions `(state, payload, ctx) => state` → a browser store with `useSyncExternalStore` → one `useDemo()` hook. See `src/domain`, `src/data`.
- **Persistence:** save right after each change, flush on page hide, and show storage failures. See `src/data/store.ts`.
- **App shell pattern:** a dark sidebar on desktop, a bottom bar on phones, and a demo banner with Reset.
- **Photo handling:** resize in a canvas before storing, now kept in IndexedDB instead of `localStorage`.
- **Labeling:** every simulated send is marked as simulated.

**Not reused:** the construction domain (projects, cost codes, change orders), the Express/MongoDB server, and the account area.

**Added:** TypeScript (the money, date and permission rules benefit from types), and jsPDF for real downloadable invoice PDFs, loaded only when a PDF is generated.

## Architecture

```
src/
  domain/            Pure business rules. No React, no storage. Reusable on a server.
    types.ts           Entities: users, customers, properties, systems, jobs, visits, quotes,
                       invoices, payments, agreements/terms, photos, shifts/job time, messages, reminders
    time.ts            America/New_York conversions (DST-safe), calendar-month math with month-end handling
    money.ts           Integer cents, rounding, parsing
    scheduling.ts      Next-slot search, manual booking checks, conflicts
    agreements.ts      Price, +6/+12-month targets, isolated renewal-anchor rule, status
    billing.ts         Totals, demo tax, deposits, quote validity, ledger balances, invoice status
    payments.ts        Payment-provider boundary (simulated or Stripe)
    accounting.ts      What goes to QuickBooks, in what shape, and what still needs sending
    reminders.ts       Plan → reconcile → send: de-duplicated, stale ones canceled with reasons
    timeclock.ts       Shifts, non-overlapping job timers, corrections with audit trail, totals
    location.ts        Job matching, ambiguity, freshness ("never stale-as-live")
    permissions.ts     Roles/capabilities + the field and customer-portal projections
  data/
    actions/           Every change the app can make (one module per area)
    seed.ts            Fictional demo data, built by running the real actions at past times
    dispatch.ts        Runs an action at a time, then reconciles reminders
    store.ts, photoStore.ts, DemoProvider.tsx, selectors.ts
  integrations/        Browser side of Stripe/QuickBooks: API client, sync runner, background checks
  pdf/                 Invoice data model (customer-safe fields only) + jsPDF renderer
  pages/, components/, shell/, portal/, ui/   The screens
server/                                       Integration server (Stripe, QuickBooks sign-in + API), mounted in dev/preview
scripts/walkthrough.mjs                       Browser walkthrough (Chrome via playwright-core)
```

Screens never copy customer data. They hold IDs and read the current customer and property records. Issued quotes and invoices keep their own snapshot of prices, tax rate and approved version.

## Validation results

Run on Nov 30, 2026, after adding Stripe and QuickBooks:

| Check | Result |
|---|---|
| `npm run typecheck` | Clean (TypeScript strict) |
| `npm test` | **90 passing.** 26 rule checks: calendar months and DST, scheduling, agreements, billing math, the time clock, location. 21 acceptance-scenario checks covering all 11 scenarios. 18 checks that the seeded demo story holds when opened on a weekday morning, weekday afternoon, weekend, holiday, year-end and just after the daylight-saving change. 14 QuickBooks sync checks (order, start date, deposits, voids, rejections, retries, duplicate customers and name clashes, totals, payouts, Stripe details). 7 integration-server checks. 4 invoice-PDF checks (payment history with reference numbers and running balance; no processor fee; text the PDF font can't print is cleaned). |
| `npm run build` | Passes. Main bundle 227 KB gzipped. The PDF library loads only when a PDF is made. No server code or secrets in the browser bundle. |
| `npm run walkthrough` | **25/25 steps** in Chrome at a fixed Wednesday 9:30 AM, desktop and phone width, **no console errors**. |

The automated checks caught and fixed real problems along the way:

- A decorative shape on the clock card was blocking taps on **Clock in**.
- Pages kept the previous page's scroll position.
- Returning from a customer portal to the staff app flipped back to the customer.
- On some dates the seeded "today" collided with an agreement visit.
- Unpaid due-on-receipt invoices showed as overdue the very next day (now a 14-day display grace, listed in ASSUMPTIONS.md).
- Invoice text messages claimed a PDF was attached.
- The invoice PDF drew row lines through the next row's text, and a "−" minus sign (or any character outside the PDF's built-in font, like "→") made a whole line print spaced out and overlap its neighbours.

## Limitations of the demo

- **No real security.** The role switcher and portal tokens only *demonstrate* the access rules. Production must enforce staff permissions and customer ownership on the server, including photo files and portal links (see [NEXT_PHASE.md](NEXT_PHASE.md)).
- **Browser-only.** Reminders run only while the page is open. Data lives in one browser. Clearing site data or pressing Reset removes it.
- **Simulated GPS.** Arrival, departure, imprecise and unavailable locations are buttons in Demo controls. A basic browser can't promise continuous or locked-phone location.
- **Payments.** No card form exists in the app. Without a Stripe key, checkout outcomes are chosen by hand. With one, Stripe's page takes the card. Refunds aren't built yet (use the Stripe Dashboard).
- **QuickBooks sync runs while the app is open,** because records live in this browser. Production moves it to the server.
- **Photo storage** is limited by the browser's quota (photos are resized to about 1600 px). Sample photos are simple drawn illustrations labeled "SAMPLE PHOTO".
- **New addresses aren't geocoded.** They get a stable simulated map point near Columbia, SC.
- **Prices, tax rate, Venmo handle and holidays are placeholders.** Each is labeled in the app and listed in [ASSUMPTIONS.md](ASSUMPTIONS.md).
- All customers, addresses, phone numbers and emails are **fictional**. Staff contact details are fictional demo addresses. No real Jobber data is used.
