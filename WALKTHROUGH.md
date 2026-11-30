# Try the Hoffman HVAC demo

This is a practice copy of the app with made-up customers. Nothing you do here sends a real text or email, charges a card, or touches Jobber. Try things and break things: **Demo controls → Reset demo** puts everything back.

## Before you start

- **Viewing as** (top right) lets you see the app as **Destiny**, **Jacob**, **Jordan**, or any **customer's portal**. That's just for the demo. In the real app everyone signs in as themselves.
- **Demo controls** (top banner) is where you pretend time passes, pretend a phone arrived at a job, or pretend the card processor answered.
- Your changes are saved **in this browser only**. Another computer or phone starts its own fresh demo.
- Anything marked **Simulated** is what would be sent in real life. You can read every one in **Demo controls → Notification log**.

Demo controls also has a **Try the workflows** list with a shortcut for each step below.

---

## 1. Add a customer with two addresses *(Destiny)*

Customers → **New customer**. Enter the billing contact once, then add **Property 1** and **Add another property** for a second address. Add equipment to each one: brand, model, serial number, install date, and warranty dates only if you know them. Gate codes, pets and access notes are **team-only**. They never appear on invoices, PDFs or the customer's portal.

On the customer page, press **Appointment** on either property. Its address and equipment are already filled in.

## 2. Sell a maintenance agreement *(Jacob)*

Open **Margaret Ellison** → *Rental — Brookfield Ct* → **Agreement**. Two systems shows **$520/year** with two 2-hour visits.

Create it, then **Record payment**. Try a partial payment first: nothing gets scheduled. Pay the rest and the agreement turns **Active**. Both visits appear, due 6 and 12 months from the payment date, in the first open slot that fits (weekdays, 9–3, 30-minute gaps, closed days skipped).

## 3. See visits that had to move *(Jacob)*

Billing → Agreements → **A-1001** (Ellison home). It was paid on May 31, so visit 1 is due Nov 30. Visit 2 is due May 31, which is Memorial Day in the sample closures, so it moved to June 1. Moving visit 1 never moves visit 2.

On **Schedule**, the 8-hour rooftop job for Sandpiper Dental sits in **Needs scheduling**, because a visit that long never fits 9–3 and is never split. You can book it yourself with extended hours to 5 PM.

## 4. Renew an agreement *(Jacob)*

Open **Dennis & Kay Porter** → agreement **A-1002**. Their last visit landed the day after their anniversary because that day was closed. Press **Start renewal**: nothing is charged and no visits are added until it's paid. Record the payment, and the new year's visits appear while last year's final visit stays right where it was.

## 5. A repair, start to finish *(Jordan → Jacob → Destiny)*

- **Jordan:** Today → clock in → **Lucas Freeman** → **Start job**. Add the igniter under **Materials** and take or upload a photo. Jordan never sees prices.
- **Jacob:** open the same job → **Record "Customer approved onsite"**, enter the price and who approved. No signature needed.
- **Jordan:** **Complete job**. It goes to **Ready to invoice**. Nothing is emailed yet.
- **Destiny:** Billing → **Review**. Check prices and decide whether each material is billable or included. Tick the photos to include, then **Download PDF** to see the real invoice. **Review & send** shows the email with the PDF attached, plus the text message.

## 6. An installation quote with a deposit *(customer → Jacob)*

- Switch **Viewing as** to **Gloria Mendez**. In her portal: Billing → her quote → **Approve**. It shows exactly when it expires.
- Switch to **Jacob** and open her job. **Start job** is blocked: *Deposit pending*.
- Back as **Gloria**: **Pay deposit online** → *Simulate success*. Try *pending* or *failure* first, and her balance won't move.
- As **Jacob**: start and complete the job, then review the invoice. The deposit is credited, and only the remaining balance is due.

Expired quotes (try **Dennis & Kay Porter's** dehumidifier) can't be approved until you press **Reissue**.

## 7. Record a check and cash *(Destiny or Jacob)*

Billing → Invoices → **Tom Bradley** → **Record payment**. A check needs its check number. Then record some cash. The payment list shows each one, who recorded it, and what's still owed. **Download PDF** now includes a **Payment history** table: each payment's date, method, check number or transaction IDs, who recorded or verified it, and the balance left after it.

## 8. Share only some photos *(Jacob)*

On **Priya Natarajan's** job, tick **Show in portal** on one photo. Switch to Priya's portal → **My equipment**: only that photo shows. The garage-code photo and team notes never appear.

## 9. Messages and reminders

- As **Ray & Lena Whitaker** (portal) → Messages → reply. As **Jacob**, it's waiting in **Messages** with an unread dot, already linked to their job and address.
- **Demo controls → +1 day**: reminders that came due are "sent". See them in the **Notification log**.
- Reschedule the Whitaker install. In the log's **Reminder queue → Canceled**, the old reminder says *Appointment rescheduled*, so nobody gets a stale one.

## 10. Jordan's workday

As **Jordan**: **Clock in**. In Demo controls, **Arrive** at a job: his time now counts toward that job. **Leave property**: job time stops, but he's still on the clock, because driving counts as work time. Arrive at **Sharon Holt** (next door to the Ellison rental) and the app asks which job he's at instead of guessing. **Clock out** stops location tracking.

As **Destiny**: **Time** shows everyone's week. Use **Correct** to fix a forgotten clock-out. Your name and reason are kept. (Jacob's shift from yesterday is one to fix.)

## 11. Who sees what

As **Jordan**, try Billing or Customers: not available. On a job, he sees the address, contacts, gate code, materials and his own time, but no prices or invoices. As any **customer**, you only see your own homes, visits, quotes, invoices, shared photos and messages.

## 12. Stripe and QuickBooks *(Destiny)*

**Settings → Integrations** shows both connections. In the demo they're stand-ins (labeled *Simulated*): every customer, issued invoice and payment has already been copied to a pretend QuickBooks company. Each invoice shows its QuickBooks number under the title.

- Pay an invoice online as a customer (step 6). As Destiny, open that invoice: the payment shows a Stripe-style transaction ID, the card and the processing fee. In Integrations → *Recent QuickBooks activity*, the payment and its fee went to QuickBooks within a second.
- Press **Demo: reject the next record**, then record a check on any invoice. It lands in **Needs attention** (Billing shows a red banner). Press **Retry** and it goes through.

With real accounts connected, the same screen connects to Stripe's checkout page and to Hoffman's QuickBooks. [INTEGRATIONS.md](INTEGRATIONS.md) explains how.

---

**What to tell Destiny:** anything confusing, missing, or worded wrong. Labels, steps and defaults are all easy to change. The open questions are listed in [ASSUMPTIONS.md](ASSUMPTIONS.md).
