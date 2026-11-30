# Connecting Stripe and QuickBooks

The app can now take card payments through **Stripe** and keep **QuickBooks Online** up to date on its own. Each thing is entered once, in the app:

- A customer pays online → Stripe confirms it → the invoice is marked paid with Stripe's transaction number → the payment, Stripe's fee and later the bank deposit are copied into QuickBooks.
- Destiny records a check, cash or Venmo → the payment, with its check number, goes to QuickBooks applied to the right invoice.

**With no keys connected, nothing breaks.** Stripe checkout and QuickBooks use clearly labeled stand-ins (a simulated checkout and a simulated QuickBooks company), so the demo still shows the whole workflow. That's what the hosted demo does.

Start with **test accounts** (Stripe test mode and a QuickBooks sandbox). Real money and Hoffman's real books come later, with the production phase ([below](#going-live-later)).

---

## What you need

| Account | Who should own it | Cost | What it's for |
|---|---|---|---|
| **Stripe account** | Hoffman HVAC LLC (Jacob or Destiny signs up; add yourself as a team member with the *Developer* role) | No monthly fee; per-payment fees | Card, Apple Pay, Google Pay and Cash App Pay checkout |
| **Intuit Developer account** | You (whoever maintains the app) | Free | Creates the "app" that's allowed to talk to QuickBooks |
| **QuickBooks Online** company | Hoffman's existing subscription. An **admin** user approves the connection | Existing | The books. Must be QuickBooks **Online**, not Desktop |
| **Their accountant** (about 15 minutes) | — | — | Picks which QuickBooks products/services and accounts to use, the sync start date, and how sales tax is handled |

For testing you only need the Stripe account in test mode and the Intuit Developer account, which comes with a sandbox company.

---

## Step 1: Stripe in test mode (about 10 minutes)

1. Sign up or sign in at [dashboard.stripe.com](https://dashboard.stripe.com). Use **test mode** (or a *Sandbox*, which newer accounts get instead of a toggle). No real money moves.
2. Go to **Developers → API keys** and copy the **Secret key**. It starts with `sk_test_`. Don't use the `pk_test_` publishable key; the app will say so if you do.
3. In the project folder, copy `.env.example` to `.env` and paste it in:
   ```
   STRIPE_SECRET_KEY=sk_test_...
   ```
4. Optional: to offer **Cash App Pay**, turn it on in Stripe under **Settings → Payment methods**. Cards, Apple Pay and Google Pay are on by default.
5. Restart `npm run dev`. The terminal shows `Integrations: Stripe test mode`.

**Try it:** switch *Viewing as* to a customer with an unpaid invoice (for example *Sandpiper Family Dental*) → open the invoice → **Pay online** → **Continue to secure checkout**. On Stripe's page use card `4242 4242 4242 4242`, any future date, any CVC. You come back to "Payment received". As Destiny, open the invoice: the payment shows **Stripe (test mode) · Visa •••• 4242 · pi_… · fee $…** with **View in Stripe**.

---

## Step 2: QuickBooks sandbox (about 20 minutes)

1. Sign up or sign in at [developer.intuit.com](https://developer.intuit.com).
2. **Create an app** → *QuickBooks Online and Payments*, and give it the **Accounting** permission (`com.intuit.quickbooks.accounting`). Name it something like "Hoffman HVAC operations".
3. Under **Keys & credentials** (Development), copy the **Client ID** and **Client Secret**.
4. In the same place, add this **Redirect URI** exactly:
   ```
   http://localhost:5173/api/quickbooks/callback
   ```
5. Intuit creates a **sandbox company** for you automatically (Dashboard → *Sandbox*).
6. Add the keys to `.env` and restart `npm run dev`:
   ```
   QUICKBOOKS_CLIENT_ID=...
   QUICKBOOKS_CLIENT_SECRET=...
   QUICKBOOKS_ENVIRONMENT=sandbox
   ```
7. In the app (as Destiny or Jacob): **Settings → Integrations → Connect to QuickBooks**. Sign in with your Intuit account, choose the sandbox company, and approve.
8. Back in the app, a setup window opens:
   - **Start date:** only invoices issued and payments received on or after this date are sent. For the sandbox, pick an earlier date if you want the demo's sample invoices to go in.
   - **Labor & services** (required), **Materials**, **Maintenance agreements:** pick the QuickBooks product/service for each kind of invoice line (the sandbox has one called *Services*).
   - **Stripe clearing** and **Stripe fees:** press **Create** for each. The app adds a "Stripe Clearing" bank-type account and a "Stripe Fees" expense account.
   - **Bank account Stripe pays out to:** the sandbox's *Checking*.
   - Press **Start syncing**.
9. Open the sandbox QuickBooks and look under **Sales → Customers** and **Invoices**. Open a payment: the memo has the Stripe payment and charge IDs, and checks have their check number in *Reference no.*

---

## What ends up in QuickBooks

| In the app | In QuickBooks |
|---|---|
| A customer's first issued invoice or payment | **Customer.** If one with the same name and email already exists, it's reused, not duplicated |
| Invoice sent (or issued because it was paid) | **Invoice** with the same number, lines, quantities, prices and tax. Drafts are never sent |
| Customer pays online (Stripe) | **Payment** applied to the invoice, deposited to *Stripe Clearing*. Memo: Stripe payment ID, charge ID, card. Plus an **expense** for Stripe's fee, from *Stripe Clearing* |
| Check, cash, Venmo, Cash App recorded | **Payment** applied to the invoice (check number in *Reference no.*), in *Undeposited Funds* for Destiny to group into the bank deposit as usual |
| Deposit paid before the work | **Payment** held as a customer credit, then applied to the final invoice once it's issued |
| Stripe sends money to the bank | **Transfer** from *Stripe Clearing* to the bank account |
| Customer details changed | Customer updated |
| Payment voided in the app | Payment voided in QuickBooks |

**How it lines up with the bank:** each Stripe deposit shows up in the QuickBooks bank feed. **Match** it to the transfer the app created. Don't *Add* it, or it's counted twice. *Stripe Clearing* should then sit at (about) zero.

**Rules that keep the two in step:**
- Change invoices and payments **in the app**. If someone edits one in QuickBooks, the next change from the app overwrites it.
- Use **only one** thing to send Stripe payments to QuickBooks. Don't also turn on Stripe's QuickBooks app or a tool like Synder, and **turn off Jobber's QuickBooks sync** when Hoffman switches over.

**When something doesn't go through:** it appears under **Settings → Integrations → Needs attention**, with a red banner on Billing. Fix the cause, then press **Retry**. If it was entered in QuickBooks by hand instead, press **Handled in QuickBooks**. Connection problems retry on their own every 5 minutes. The app also flags any invoice whose QuickBooks total doesn't match (usually a sales tax setting).

---

## Going live (later)

Use live keys **only after the production phase** in [NEXT_PHASE.md](NEXT_PHASE.md). Right now the app's records live in one browser, and sync runs only while the app is open there. A customer paying on their own phone wouldn't reach Destiny's copy. That changes once there's a shared server and database. Before going live:

1. **Production app running** with the shared database and staff sign-in, hosted on an **https** web address. Intuit doesn't accept `localhost` addresses for production keys.
2. **Stripe:** activate the account (business details, EIN, bank account, owner identity). Add the logo and colors for the checkout page, and set the statement descriptor (e.g. HOFFMAN HVAC). Then use a **live restricted key** (`rk_live_…`) that can only create Checkout Sessions and read payments, charges, balance transactions and payouts.
3. **Intuit:** request **production keys** in the developer portal. Intuit asks you to complete its app assessment questionnaire and give a privacy policy and end-user agreement link. Set `QUICKBOOKS_ENVIRONMENT=production` and the production redirect URI. Intuit meters some API use under its App Partner Program. This app's use is small (mostly creating records), but check the current tiers then.
4. **Accountant sign-off** on the products/services, accounts and sales tax. If Hoffman's QuickBooks uses Automated Sales Tax, test that it accepts the app's tax amounts.
5. **Cutover day:** turn off Jobber's QuickBooks sync and any other Stripe→QuickBooks tool. Connect the live company with **start date = cutover day**, so nothing from before is duplicated.

---

## Reference

**`.env` settings** (secrets stay on the computer running the app; never prefix them with `VITE_`):

| Variable | Example | Notes |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` | Secret or restricted key. `sk_live_`/`rk_live_` charges real cards |
| `QUICKBOOKS_CLIENT_ID` / `QUICKBOOKS_CLIENT_SECRET` | | From your Intuit app's *Keys & credentials* |
| `QUICKBOOKS_ENVIRONMENT` | `sandbox` | `sandbox` or `production` (must match the keys) |
| `QUICKBOOKS_REDIRECT_URI` | `http://localhost:5173/api/quickbooks/callback` | Must match the Intuit app exactly. Change it if you run on another port |
| `APP_BASE_URL` | `https://app.hoffmanhvacllc.com` | Optional. Where Stripe sends customers back to (default: the address the app was opened on) |

**Where things are:**
- `server/`: the integration server (Stripe, QuickBooks sign-in and API calls). It runs inside `npm run dev` and `npm run preview`.
- `src/domain/accounting.ts`: the rules for what goes to QuickBooks and in what shape (tested in `accounting.test.ts`).
- `src/integrations/`: the sync runner, Stripe result handling and background checks.
- `src/pages/Integrations.tsx`: the Settings → Integrations screen.

**Security:**
- The browser never sees the Stripe or QuickBooks secrets, and the app never sees card numbers.
- QuickBooks sign-in tokens are kept in `.integrations/quickbooks.json` on this computer. Don't share or commit it (it's git-ignored).
- The integration server only answers requests from the same computer and from the app itself. This is a stopgap: production puts these endpoints behind staff sign-in.

**Troubleshooting:**
- *"Stripe rejected the secret key"*: check for a typo or a `pk_` key, then restart.
- *Intuit says the redirect URI is invalid*: the URI in `.env` and in the Intuit app must match character for character, including the port.
- *"Sync is paused"*: QuickBooks was disconnected, or a different company is connected. Use **Connect again** or **Set up** on the Integrations screen.
- *A Stripe payment didn't show up*: if the customer closed the page before coming back, the app checks with Stripe every minute while it's open. Payments also show in the Stripe Dashboard with the invoice number in their description.

**Not built yet:** refunds through Stripe (issue them in the Stripe Dashboard for now and record the correction in QuickBooks), Stripe disputes, and QuickBooks Desktop.
