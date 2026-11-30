// End-to-end walkthrough of the demo in a real browser (Chrome via playwright-core).
//
//   npm run build && npx vite preview --port 4173      (in one terminal)
//   node scripts/walkthrough.mjs [screenshotDir]         (in another)
//
// The browser clock is fixed to Wednesday 2026-11-18, 9:30 AM New York time, so the seeded
// demo data is the same every run. Each step checks what the screen shows.

import { chromium } from "playwright-core";
import { mkdirSync, existsSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const OUT = process.argv[2] ?? "walkthrough-shots";
mkdirSync(OUT, { recursive: true });
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((p) => existsSync(p));

const results = [];
const errors = [];
let shot = 0;

const browser = await chromium.launch({ executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
await context.clock.install({ time: new Date("2026-11-18T14:30:00.000Z") });
const page = await context.newPage();
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(`PAGE ERROR: ${e.message}`));

async function step(name, fn) {
  try {
    await fn();
    results.push(["PASS", name]);
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push(["FAIL", name, e.message.split("\n")[0]]);
    console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`);
  }
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png`, fullPage: true }).catch(() => {});
}
const see = (text, opts = {}) => page.getByText(text, { exact: false, ...opts }).first().waitFor({ timeout: 6000 });
const notSee = async (text) => {
  if ((await page.getByText(text).count()) > 0) throw new Error(`Unexpected text on page: ${text}`);
};
const as = async (label) => {
  await page.locator('select[aria-label="Demo: view the app as"]').selectOption({ label });
  await page.waitForTimeout(400);
};
const go = async (path) => {
  await page.goto(BASE + path);
  await page.waitForTimeout(400);
};
const click = (text) => page.getByRole("button", { name: text }).first().click();
const modal = () => page.locator("dialog[open]").last();
const pickOption = async (select, text) => {
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  await select.selectOption(value);
};
const openDemoControls = async () => {
  await page.getByRole("button", { name: /Demo controls/ }).click();
  await page.waitForTimeout(300);
};
const closeModal = async () => {
  await modal().getByRole("button", { name: "Close" }).first().click();
  await page.waitForTimeout(200);
};

await go("/");
await page.evaluate(() => localStorage.clear());
await go("/");

// ---------------------------------------------------------------------------
await step("Opens as Jacob with demo banner, clock and forgotten clock-out", async () => {
  await see("Fictional data");
  await see("Wed, Nov 18");
  await see("Did you forget to clock out?");
  await see("Ready to invoice");
});

await step("1. Destiny adds a customer with two properties and equipment at each", async () => {
  await as("Destiny — owner, office");
  await go("/customers/new");
  const cust = page.locator("section.panel", { hasText: "Customer & billing contact" });
  await cust.getByLabel("Customer name").fill("Nadia Brooks");
  await cust.getByLabel("Phone").fill("(803) 555-0177");
  await cust.getByLabel("Email", { exact: true }).fill("nadia@example.com");
  await cust.getByLabel("Billing Street").fill("10 Elm St");
  await cust.getByLabel("City").fill("Columbia");
  await cust.getByLabel("ZIP").fill("29201");
  const p1 = page.locator("section.panel", { hasText: "Property 1" });
  await p1.getByRole("button", { name: "Add equipment" }).click();
  await p1.getByLabel("Name", { exact: true }).fill("Heat pump");
  await p1.getByLabel("Brand").fill("Trane");
  await click("Add another property");
  const p2 = page.locator("section.panel", { hasText: "Property 2" });
  await p2.getByLabel("Property name").fill("Lake house");
  await p2.getByLabel("Service Street").fill("5 Shoreline Dr");
  await p2.getByLabel("City").fill("Chapin");
  await p2.getByLabel("ZIP").fill("29036");
  await p2.getByLabel("Gate / door code").fill("7788");
  await p2.getByRole("button", { name: "Add equipment" }).click();
  await p2.getByLabel("Name", { exact: true }).fill("Upstairs AC");
  await p2.getByLabel("Brand").fill("Lennox");
  await page.getByRole("button", { name: "Save customer" }).first().click();
  await page.waitForURL(/\/customers\/cus-/);
  await see("Lake house");
  await see("5 Shoreline Dr");
  await see("Upstairs AC");
});

await step("1b. Booking at the second property reuses its address without retyping", async () => {
  await page.locator("section.panel", { hasText: "Lake house" }).getByRole("button", { name: "Appointment" }).click();
  await modal().getByRole("button", { name: "Maintenance" }).click();
  await see("First opening that fits");
  await modal().getByRole("button", { name: "Book appointment" }).click();
  await page.waitForURL(/\/jobs\//);
  await see("5 Shoreline Dr");
  await see("Gate / door code");
});

await step("2. Jacob sells a two-system agreement: $520, activates only on full payment", async () => {
  await as("Jacob — owner, field");
  await go("/customers");
  await page.getByRole("link", { name: /Margaret Ellison/ }).click();
  await page.locator("section.panel", { hasText: "Rental — Brookfield Ct" }).getByRole("button", { name: "Agreement" }).click();
  await see("2 systems × $260.00 = $520.00 per year");
  await modal().getByRole("button", { name: "Create agreement" }).click();
  await page.waitForURL(/\/agreements\//);
  await see("Awaiting payment");
  await click("Record payment");
  await modal().getByRole("button", { name: "Cash", exact: true }).click();
  await modal().getByLabel("Amount received").fill("200");
  await modal().getByRole("button", { name: "Record payment" }).click();
  await see("Partially paid");
  await see("No visits yet");
  await click("Record payment");
  await modal().getByRole("button", { name: "Check", exact: true }).click();
  await modal().getByLabel("Check number (required)").fill("5512");
  await modal().getByRole("button", { name: "Record payment" }).click();
  await see("Term 1 · visit 1 of 2");
  await see("Term 1 · visit 2 of 2");
  await see("Target Tue, May 18, 2027");
  await see("2 hrs");
});

await step("3. Ellison home: month-end anchor and holiday move the visit to the next fit", async () => {
  await go("/billing/agreements");
  await page.getByRole("row", { name: /A-1001/ }).click();
  await see("Target Mon, Nov 30, 2026");
  await see("Target Mon, May 31, 2027");
  await see("Moved to next fit");
  await go("/schedule");
  await see("Needs scheduling");
  await see("never split");
});

await step("4. Renew the Porter agreement: final visit kept, new visits only after payment", async () => {
  await go("/customers");
  await page.getByRole("link", { name: /Dennis & Kay Porter/ }).click();
  await page.getByRole("link", { name: /A-1002/ }).click();
  await see("After the anniversary because of availability");
  await click("Start renewal");
  await see("Renewal (term 2) — awaiting payment");
  await notSee("Term 2 · visit 1 of 2");
  await click("Record payment");
  await modal().getByRole("button", { name: "Cash", exact: true }).click();
  await modal().getByRole("button", { name: "Record payment" }).click();
  await see("Term 2 · visit 1 of 2");
  await see("Term 1 · visit 2 of 2");
  await see("Early renewal: starts at the previous term's anniversary");
});

await step("10a. Jordan clocks in and arrives at the Freeman job (simulated GPS)", async () => {
  await as("Jordan — field");
  await see("Clocked out");
  await click("Clock in");
  await see("Clocked in since");
  await openDemoControls();
  await pickOption(modal().getByLabel("Arrive at job"), "Lucas Freeman");
  await modal().getByRole("button", { name: "Arrive" }).click();
  await see("Arrived");
  await closeModal();
  await see("You're at");
  await see("Location live");
});

await step("5a. Jordan starts the repair, adds a material and a photo (no prices shown)", async () => {
  await page.getByRole("button", { name: "Start job" }).first().click();
  await page.getByRole("link", { name: "Open job" }).click();
  await page.waitForURL(/\/jobs\//);
  await notSee("$");
  await page.getByRole("button", { name: "Add material" }).click();
  await modal().getByLabel("Search catalog").fill("igniter");
  await modal().getByRole("button", { name: "Add" }).first().click();
  await see("Hot surface igniter");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "igniter.png", mimeType: "image/png", buffer: png });
  await see("1 photo added");
  await see("Internal");
});

await step("5b. Jacob records “Customer approved onsite” with the price", async () => {
  await as("Jacob — owner, field");
  await go("/customers");
  await page.getByRole("link", { name: /Lucas Freeman/ }).click();
  await page.getByRole("link", { name: /Repair \/ service call/ }).first().click();
  await click("Record “Customer approved onsite”");
  await modal().getByLabel("Price (set by Jacob)").fill("240");
  await modal().getByRole("button", { name: "Record approval" }).click();
  await see("Customer approved onsite · $240.00");
});

await step("10b. Jordan leaves the property: job time stops, still clocked in", async () => {
  await as("Jordan — field");
  await openDemoControls();
  await modal().getByRole("button", { name: "Leave property" }).click();
  await see("Left the property");
  await closeModal();
  await see("Not on a job");
});

await step("10c. Ambiguous location asks Jordan to choose; clock-out stops tracking", async () => {
  await go("/");
  await see("Clocked in since");
  await openDemoControls();
  await pickOption(modal().getByLabel("Arrive at job"), "Sharon Holt");
  await modal().getByRole("button", { name: "Arrive" }).click();
  await see("Couldn't tell which job");
  await closeModal();
  await see("Which job are you at?");
  await page.getByRole("button", { name: /Sharon Holt/ }).first().click();
  await see("Time now counts toward job");
  await click("Clock out");
  await see("Clocked out");
  await openDemoControls();
  if (!(await modal().getByRole("button", { name: "Leave property" }).isDisabled())) throw new Error("Location sim should be disabled when clocked out");
  await see("location not collected");
  await closeModal();
});

await step("5c. Jordan completes the job; it goes to Ready to invoice (nothing emailed)", async () => {
  await go("/");
  const freemanLink = page.getByRole("link", { name: /Lucas Freeman/ }).first();
  await freemanLink.click();
  await click("Complete job");
  await modal().getByRole("button", { name: "Mark complete" }).click();
  await see("Ready to invoice");
});

await step("5d. Destiny reviews, selects the photo, downloads the PDF and sends it", async () => {
  await as("Destiny — owner, office");
  await go("/billing");
  await page.getByRole("link", { name: /Lucas Freeman/ }).click();
  await see("Draft — not sent");
  await page.getByLabel("On invoice").first().check();
  const [download] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
  if (!(await download.suggestedFilename()).endsWith(".pdf")) throw new Error("No PDF");
  await download.saveAs(`${OUT}/invoice-draft.pdf`);
  await click("Review & send");
  await modal().getByRole("button", { name: "Send (simulated)" }).click();
  await see("Invoice sent");
  await see(".pdf — download");
  await see("due on receipt");
});

await step("6a. Gloria approves her quote in the portal (no signature)", async () => {
  await as("Gloria Mendez");
  await page.waitForURL(/\/portal\//);
  await page.getByRole("link", { name: /Billing/ }).click();
  await page.getByRole("link", { name: /Sunroom ductless mini split/ }).click();
  await see("Valid through");
  await click(/^Approve /);
  await see("You approved this quote");
  await see("Deposit due");
});

await step("6b. Starting the installation is blocked until the deposit is paid", async () => {
  await click("Staff app");
  await go("/billing/quotes");
  await page.getByRole("row", { name: /Q-312/ }).click();
  await page.getByRole("link", { name: /Job #/ }).first().click();
  await see("Deposit pending — installation can't start yet");
  if (!(await page.getByRole("button", { name: "Start job" }).first().isDisabled())) throw new Error("Start should be disabled");
});

await step("6c. Gloria pays the 25% deposit online (simulated success)", async () => {
  await as("Gloria Mendez");
  await page.getByRole("link", { name: /Billing/ }).click();
  await page.getByRole("link", { name: /Sunroom ductless mini split/ }).click();
  await click("Pay deposit online");
  await see("never asks for or stores card numbers");
  await modal().getByRole("button", { name: "Simulate success" }).click();
  await see("Payment confirmed");
  await modal().getByRole("button", { name: "Done" }).click();
  await see("Deposit received");
});

await step("6d. Jacob starts and completes the install; invoice bills only the remaining balance", async () => {
  await click("Staff app");
  await go("/billing/quotes");
  await page.getByRole("row", { name: /Q-312/ }).click();
  await page.getByRole("link", { name: /Job #/ }).first().click();
  await click("Start job");
  await click("Complete job");
  await modal().getByRole("button", { name: "Mark complete" }).click();
  await page.getByRole("link", { name: "Review invoice" }).first().click();
  await see("Deposit credit");
  await see("$4,499.50");
  await see("$3,374.62");
});

await step("7. Destiny records a check (number required) and cash on Tom Bradley's invoice", async () => {
  await as("Destiny — owner, office");
  await go("/billing/invoices");
  await page.getByRole("row", { name: /Tom Bradley/ }).click();
  await click("Record payment");
  await modal().getByLabel("Amount received").fill("1000");
  await modal().getByRole("button", { name: "Record payment" }).click();
  await see("Check number is required for checks.");
  await modal().getByLabel("Check number (required)").fill("4471");
  await modal().getByRole("button", { name: "Record payment" }).click();
  await click("Record payment");
  await modal().getByRole("button", { name: "Cash", exact: true }).click();
  await modal().getByLabel("Amount received").fill("500");
  await modal().getByRole("button", { name: "Record payment" }).click();
  await see("Check #4471");
  await see("recorded by Destiny");
  await see("$1,145.00");
});

await step("8. Share one of Priya's photos; internal photos and gate codes stay out of her portal", async () => {
  await go("/billing");
  await page.getByRole("link", { name: /Priya Natarajan/ }).click();
  await page.getByRole("link", { name: /Job #/ }).first().click();
  await page.getByLabel("Show in portal").first().check();
  await as("Priya Natarajan");
  await page.getByRole("link", { name: "My equipment" }).click();
  await see("Photos shared with you");
  await notSee("Garage keypad");
  await notSee("Garage code");
});

await step("9a. Whitaker messages from the portal; owners see it unread in the app", async () => {
  await as("Ray & Lena Whitaker");
  await page.getByRole("link", { name: /Messages/ }).click();
  await page.getByRole("link", { name: /Deposit for the new heat pump/ }).click();
  await page.getByLabel("Message").fill("Also — what time will you arrive?");
  await click("Send");
  await see("Also — what time will you arrive?");
  await click("Staff app");
  await go("/messages");
  await page.getByRole("link", { name: /Ray & Lena Whitaker/ }).click();
  await page.getByLabel("Reply").fill("We'll be there at 9. A check is fine for the deposit.");
  await click("Send");
  await see("We'll be there at 9");
});

await step("9b. Advance the clock: reminders are sent (simulated) and logged", async () => {
  await openDemoControls();
  await modal().getByRole("button", { name: "+1 day" }).click();
  await see("reminder");
  await closeModal();
  await go("/notifications");
  await see("Deliveries");
  await see("Simulated");
});

await step("9c. Reschedule Whitaker's install: its pending reminder is canceled as stale", async () => {
  await go("/customers");
  await page.getByRole("link", { name: /Ray & Lena Whitaker/ }).click();
  await page.getByRole("link", { name: /Heat pump & air handler replacement/ }).first().click();
  await page.locator("section.panel", { hasText: "Appointment" }).getByRole("button").first().click();
  await modal().getByRole("button", { name: "Reschedule" }).click();
  await modal().getByLabel("Earliest date").fill("2026-12-07");
  await modal().getByRole("button", { name: "Save new time" }).click();
  await go("/notifications");
  await page.getByRole("button", { name: /Reminder queue/ }).click();
  await page.getByRole("button", { name: "Canceled" }).click();
  await see("Appointment rescheduled");
});

await step("10d. Owner corrects Jordan's clock-out; who/why is kept", async () => {
  await as("Destiny — owner, office");
  await go("/time");
  await page.locator("section.panel", { hasText: "Jordan" }).last().getByRole("button", { name: "Correct" }).first().click();
  await modal().getByLabel("Clock out").fill("2026-11-16T12:05");
  await modal().getByLabel("Reason (required)").fill("Clocked out late from home");
  await modal().getByRole("button", { name: "Save correction" }).click();
  await see("Clocked out late from home");
});

await step("11. Jordan can't open billing or customer lists; portal hides team data", async () => {
  await as("Jordan — field");
  await go("/billing");
  await see("Not available in this view");
  await go("/customers");
  await see("Not available in this view");
  await go("/settings");
  await see("Not available in this view");
  await as("Sandpiper Family Dental");
  await notSee("Roof hatch key");
  await notSee("Office only allows roof access");
});

await step("Phone: Jordan's Today at 390px", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Staff app");
  await as("Jordan — field");
  await page.getByRole("heading", { name: "Today", exact: true }).waitFor();
  await page.getByRole("navigation", { name: "Quick navigation" }).waitFor();
});

console.log(`\n${results.filter((r) => r[0] === "PASS").length}/${results.length} steps passed`);
console.log(errors.length ? `Console errors:\n${errors.join("\n")}` : "No console errors");
await browser.close();
process.exit(results.some((r) => r[0] === "FAIL") || errors.length ? 1 : 0);
