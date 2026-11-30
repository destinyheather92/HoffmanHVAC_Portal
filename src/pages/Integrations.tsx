// Settings → Integrations: Stripe and QuickBooks connection status, QuickBooks setup, the
// "needs attention" list and recent sync activity.

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { faArrowsRotate, faBook, faCircleCheck, faCreditCard, faLinkSlash, faPlug, faPlus, faRotateRight, faServer } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { AccountingSetup, QboRef, SyncIssue, SyncLogEntry } from "../domain/types";
import { simulatedAccounting, SIMULATED_COMPANY, syncSummary } from "../domain/accounting";
import { fmtDate, fmtInstant } from "../domain/time";
import { api, type QboAccountKind, type QboListEntry, type QboLookups } from "../integrations/api";
import { useIntegrations } from "../integrations/IntegrationsProvider";
import { rejectNextSimulatedRecord } from "../integrations/quickbooks";
import { Button, Callout, Chip, Empty, Field, Icon, Modal, Panel, SimTag, Switch } from "../ui/components";
import { useToast } from "../ui/Toast";

export default function IntegrationsSettings() {
  const integ = useIntegrations();
  const [params, setParams] = useSearchParams();
  const [setupOpen, setSetupOpen] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  // Coming back from QuickBooks sign-in.
  useEffect(() => {
    const result = params.get("quickbooks");
    if (!result) return;
    if (result === "connected") void integ.refresh().then((s) => s?.quickbooks.connected && setSetupOpen(true));
    else setOauthError(params.get("message") || "QuickBooks sign-in didn't finish.");
    setParams({}, { replace: true });
  }, [params, setParams, integ]);

  return (
    <div className="stack">
      {oauthError && <Callout tone="bad" title="QuickBooks wasn't connected">{oauthError}</Callout>}
      {integ.checked && !integ.status && (
        <Callout title={<><Icon icon={faServer} /> Simulated: no integration server is running</>}>
          That's expected on the hosted demo. Stripe checkout and QuickBooks sync below run against stand-ins, so you can see the workflow. To connect real accounts, follow <strong>INTEGRATIONS.md</strong> and run the app with <code>npm run dev</code>.
        </Callout>
      )}
      <StripePanel />
      <QuickBooksPanel onSetup={() => setSetupOpen(true)} />
      <AttentionPanel />
      <SyncLogPanel />
      <SetupModal open={setupOpen} onClose={() => setSetupOpen(false)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stripe
// ---------------------------------------------------------------------------
function StripePanel() {
  const { state, run } = useDemo();
  const integ = useIntegrations();
  const mode = integ.stripeMode;
  const problem = integ.status?.stripe.problem;
  const cashApp = state.settings.payments.cashAppPay;
  return (
    <Panel
      title={<><Icon icon={faCreditCard} /> Stripe: online payments</>}
      sub={mode === "simulated" ? <SimTag>Simulated checkout</SimTag> : mode === "test" ? <Chip tone="info">Connected · test mode</Chip> : <Chip tone="brand">Connected · LIVE</Chip>}
    >
      <div className="stack-sm">
        {problem && <Callout tone="bad" title="Stripe key problem">{problem}</Callout>}
        {mode === "simulated" && <p className="small">Customers see a stand-in checkout where you choose success, pending or failure. Add a Stripe secret key to the integration server to use Stripe's real checkout page.</p>}
        {mode === "test" && <p className="small">Customers go to Stripe's secure checkout page. Test mode: no real money moves. Pay with test card <code>4242 4242 4242 4242</code>, any future date, any CVC.</p>}
        {mode === "live" && <Callout tone="warn" title="Live mode: real cards are charged">Use live keys only once the production app (shared database and staff sign-in) is running.</Callout>}
        <p className="small">Each online payment records Stripe's payment ID, charge ID, card brand and last 4 digits, and Stripe's fee. They're shown on the invoice, linked to the Stripe Dashboard, and copied into QuickBooks. The app never sees card numbers.</p>
        <div className="row-between check" style={{ cursor: "default" }}>
          <div>
            <div className="strong">Offer Cash App Pay</div>
            <div className="muted small">Cards, Apple Pay and Google Pay are always offered. Cash App Pay must also be turned on in the Stripe Dashboard (Settings → Payment methods).</div>
          </div>
          <Switch checked={cashApp} onChange={(v) => run(A.updateSettings, { patch: { payments: { cashAppPay: v } } }, { success: "Saved" })} label="Offer Cash App Pay" />
        </div>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// QuickBooks
// ---------------------------------------------------------------------------
function QuickBooksPanel({ onSetup }: { onSetup: () => void }) {
  const { state, now, run } = useDemo();
  const integ = useIntegrations();
  const toast = useToast();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const a = state.accounting;
  const st = integ.status?.quickbooks;
  const sim = a.companyId === SIMULATED_COMPANY;
  const sum = syncSummary(state, now);
  const paused = integ.qbo.mode === "paused";

  const syncNow = async () => {
    const r = await integ.syncNow();
    if (!r) return;
    toast(r.sent || r.failed ? `QuickBooks: ${r.sent} sent${r.failed ? `, ${r.failed} need attention` : ""}` : "QuickBooks is up to date", { tone: r.failed ? "error" : undefined, sub: r.stopped });
  };
  const disconnect = async () => {
    try {
      await api.quickbooks.disconnect();
      await integ.refresh();
      toast("QuickBooks disconnected", { sub: "Sync is paused. Records already in QuickBooks stay there." });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't disconnect.", { tone: "error" });
    }
    setConfirmDisconnect(false);
  };

  return (
    <Panel
      title={<><Icon icon={faBook} /> QuickBooks Online: bookkeeping</>}
      sub={sim ? <SimTag>Simulated company</SimTag> : <Chip tone={a.environment === "production" ? "brand" : "info"}>{a.environment === "production" ? "Live company" : "Sandbox company"}</Chip>}
      actions={<Button size="sm" icon={faArrowsRotate} onClick={syncNow} disabled={paused || integ.syncing || !a.setup.enabled}>{integ.syncing ? "Syncing…" : "Sync now"}</Button>}
    >
      <div className="stack">
        <p className="small">
          Customers, issued invoices, payments (with check numbers and Stripe IDs), Stripe fees and Stripe payouts are copied to QuickBooks automatically. Make changes in this app. QuickBooks gets the copy.
        </p>
        {paused && (
          <Callout tone="warn" title="Sync is paused" action={
            <div className="row wrap">
              {st?.configured && !st.connected && <a className="btn btn-primary btn-sm" href="/api/quickbooks/connect"><Icon icon={faPlug} /> Connect again</a>}
              {st?.connected && st.companyId !== a.companyId && <Button size="sm" variant="primary" onClick={onSetup}>Set up {st.companyName ?? "this company"}</Button>}
              <Button size="sm" variant="ghost" onClick={() => run(A.selectAccountingCompany, { companyId: SIMULATED_COMPANY, companyName: "", environment: "simulated", setup: simulatedAccounting().setup })}>Use the simulated company</Button>
            </div>
          }>
            {integ.qbo.reason}
          </Callout>
        )}

        <div className="kv-row row wrap" style={{ gap: 18 }}>
          <Stat label="Syncing to" value={a.companyName} />
          <Stat label="In QuickBooks" value={String(sum.synced)} />
          <Stat label="Waiting to send" value={String(sum.pending + sum.waiting)} />
          <Stat label="Needs attention" value={String(sum.errors + sum.checks)} tone={sum.errors ? "bad" : undefined} />
          {a.lastRunAt && <Stat label="Last activity" value={fmtInstant(a.lastRunAt)} />}
        </div>

        <div className="row-between check" style={{ cursor: "default" }}>
          <div>
            <div className="strong">Send changes automatically</div>
            <div className="muted small">Only invoices issued and payments received on or after {fmtDate(a.setup.startDate, { year: true })} are sent.{sim ? " (The simulated company takes everything.)" : ""}</div>
          </div>
          <Switch checked={a.setup.enabled} onChange={(v) => run(A.updateAccountingSetup, { patch: { enabled: v } }, { success: v ? "QuickBooks sync on" : "QuickBooks sync off" })} label="Automatic QuickBooks sync" />
        </div>

        {!sim && (
          <dl className="kv">
            <dt>Labor & services</dt><dd>{a.setup.items.service?.name ?? <span className="muted">Not chosen</span>}</dd>
            <dt>Materials</dt><dd>{a.setup.items.material?.name ?? <span className="muted">Same as services</span>}</dd>
            <dt>Agreements</dt><dd>{a.setup.items.agreement?.name ?? <span className="muted">Same as services</span>}</dd>
            <dt>Stripe clearing</dt><dd>{a.setup.accounts.stripeClearing?.name ?? <span className="muted">None: online payments go to Undeposited Funds; fees and payouts aren't recorded</span>}</dd>
            <dt>Stripe fees</dt><dd>{a.setup.accounts.stripeFees?.name ?? <span className="muted">Not recorded</span>}</dd>
            <dt>Payouts land in</dt><dd>{a.setup.accounts.payoutBank?.name ?? <span className="muted">Not recorded</span>}</dd>
          </dl>
        )}

        <div className="row wrap">
          {sim && st?.connected && <Button variant="primary" icon={faCircleCheck} onClick={onSetup}>Start syncing to {st.companyName ?? "QuickBooks"}</Button>}
          {sim && st?.configured && !st.connected && <a className="btn btn-primary" href="/api/quickbooks/connect"><Icon icon={faPlug} /> Connect to QuickBooks</a>}
          {!sim && !paused && <Button onClick={onSetup}>Change setup</Button>}
          {st?.connected && <Button variant="ghost" icon={faLinkSlash} onClick={() => setConfirmDisconnect(true)}>Disconnect {st.companyName ?? "QuickBooks"}</Button>}
          {sim && <Button variant="ghost" size="sm" onClick={() => { rejectNextSimulatedRecord(); toast("The simulated company will reject the next record", { sub: "Change a customer or record a payment to see it land in Needs attention." }); }}>Demo: reject the next record</Button>}
        </div>
        {sim && !st?.configured && <p className="muted small">To connect a real QuickBooks company, add your Intuit app keys to <code>.env</code> and run <code>npm run dev</code> (see INTEGRATIONS.md).</p>}
        {st?.problem && <Callout tone="warn">{st.problem}</Callout>}
      </div>
      <Modal open={confirmDisconnect} onClose={() => setConfirmDisconnect(false)} title="Disconnect QuickBooks?" sub="Sync pauses. Nothing already in QuickBooks is changed. You can connect again later and pick up where it left off." footer={<><Button onClick={() => setConfirmDisconnect(false)}>Cancel</Button><Button variant="danger" onClick={disconnect}>Disconnect</Button></>} />
    </Panel>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div>
      <div className="micro">{label}</div>
      <div className="strong" style={tone === "bad" ? { color: "var(--bad)" } : undefined}>{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Setup (real company)
// ---------------------------------------------------------------------------
function RefSelect({ id, value, options, onChange, empty }: { id: string; value?: QboRef; options: QboListEntry[]; onChange: (v?: QboRef) => void; empty: string }) {
  return (
    <select id={id} className="select" value={value?.id ?? ""} onChange={(e) => { const o = options.find((x) => x.id === e.target.value); onChange(o ? { id: o.id, name: o.name } : undefined); }}>
      <option value="">{empty}</option>
      {value && !options.some((o) => o.id === value.id) && <option value={value.id}>{value.name}</option>}
      {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.subType ? ` (${o.subType})` : o.type ? ` (${o.type})` : ""}</option>)}
    </select>
  );
}

function SetupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, run, today } = useDemo();
  const integ = useIntegrations();
  const st = integ.status?.quickbooks;
  const a = state.accounting;
  const same = !!st?.companyId && st.companyId === a.companyId;
  const [lookups, setLookups] = useState<QboLookups | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<AccountingSetup>({ enabled: true, startDate: today, items: {}, accounts: {} });
  const [liveOk, setLiveOk] = useState(false);

  const load = async () => {
    setError(null);
    try {
      setLookups(await api.quickbooks.lookups());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your QuickBooks lists.");
    }
  };
  useEffect(() => {
    if (!open) return;
    setForm(same ? { ...a.setup, enabled: true } : { enabled: true, startDate: today, items: {}, accounts: {} });
    setLiveOk(false);
    setLookups(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!st?.connected) return <Modal open={open} onClose={onClose} title="QuickBooks isn't connected">Connect a QuickBooks company first.</Modal>;
  const live = st.environment === "production";
  const items = lookups?.items ?? [];
  const banks = (lookups?.accounts ?? []).filter((x) => x.type === "Bank");
  const expenses = (lookups?.accounts ?? []).filter((x) => x.type === "Expense" || x.type === "Other Expense");
  const invoices = state.invoices.filter((i) => i.status === "sent" && !!i.issuedOn && i.issuedOn >= form.startDate).length;
  const payments = state.payments.filter((p) => !p.voided && p.receivedOn >= form.startDate).length;

  const create = async (kind: QboAccountKind) => {
    setBusy(kind);
    try {
      const acct = await api.quickbooks.createAccount(kind);
      await load();
      setForm((f) => ({ ...f, accounts: { ...f.accounts, [kind === "stripe-clearing" ? "stripeClearing" : "stripeFees"]: { id: acct.id, name: acct.name } } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the account.");
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    const ok = await run(A.selectAccountingCompany, { companyId: st.companyId!, companyName: st.companyName ?? "QuickBooks company", environment: st.environment, setup: form }, { success: `QuickBooks sync is on for ${st.companyName ?? "this company"}` });
    if (ok) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={`Sync to ${st.companyName ?? "QuickBooks"}`}
      sub={live ? "Hoffman's real QuickBooks company" : "QuickBooks sandbox (test company)"}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={faCircleCheck} disabled={!form.items.service || (live && !liveOk) || !lookups} onClick={save}>{same ? "Save setup" : "Start syncing"}</Button></>}
    >
      <div className="stack">
        {error && <Callout tone="bad" title="QuickBooks problem" action={<Button size="sm" icon={faRotateRight} onClick={load}>Try again</Button>}>{error}</Callout>}
        {!lookups && !error && <p className="muted">Loading your QuickBooks products, services and accounts…</p>}
        {lookups && (
          <>
            <Field label="Start date" hint="Only invoices issued and payments received on or after this date are sent. Pick the day after the last invoice that's already in QuickBooks (for example, from Jobber).">
              {(id) => <input id={id} type="date" className="input" style={{ maxWidth: 200 }} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />}
            </Field>
            <p className="small">With this date, <strong>{invoices}</strong> issued invoice{invoices === 1 ? "" : "s"} and <strong>{payments}</strong> payment{payments === 1 ? "" : "s"} already in the app will be sent, with their customers.</p>
            <div className="micro">Invoice lines: which QuickBooks product/service to use</div>
            <div className="form-grid">
              <Field label="Labor & services (required)">{(id) => <RefSelect id={id} value={form.items.service} options={items} empty="Choose…" onChange={(v) => setForm({ ...form, items: { ...form.items, service: v } })} />}</Field>
              <Field label="Materials">{(id) => <RefSelect id={id} value={form.items.material} options={items} empty="Same as services" onChange={(v) => setForm({ ...form, items: { ...form.items, material: v } })} />}</Field>
              <Field label="Maintenance agreements">{(id) => <RefSelect id={id} value={form.items.agreement} options={items} empty="Same as services" onChange={(v) => setForm({ ...form, items: { ...form.items, agreement: v } })} />}</Field>
            </div>
            <div className="micro">Stripe bookkeeping (recommended; ask the accountant)</div>
            <div className="form-grid">
              <Field label="Stripe clearing account" hint="Online payments land here; fees come out of it; payouts move it to the bank.">
                {(id) => (
                  <div className="stack-sm">
                    <RefSelect id={id} value={form.accounts.stripeClearing} options={banks} empty="None (use Undeposited Funds)" onChange={(v) => setForm({ ...form, accounts: { ...form.accounts, stripeClearing: v } })} />
                    {!form.accounts.stripeClearing && <Button size="sm" icon={faPlus} disabled={!!busy} onClick={() => create("stripe-clearing")}>{busy === "stripe-clearing" ? "Creating…" : "Create “Stripe Clearing”"}</Button>}
                  </div>
                )}
              </Field>
              <Field label="Stripe fees expense account">
                {(id) => (
                  <div className="stack-sm">
                    <RefSelect id={id} value={form.accounts.stripeFees} options={expenses} empty="Don't record fees" onChange={(v) => setForm({ ...form, accounts: { ...form.accounts, stripeFees: v } })} />
                    {!form.accounts.stripeFees && <Button size="sm" icon={faPlus} disabled={!!busy} onClick={() => create("stripe-fees")}>{busy === "stripe-fees" ? "Creating…" : "Create “Stripe Fees”"}</Button>}
                  </div>
                )}
              </Field>
              <Field label="Bank account Stripe pays out to">{(id) => <RefSelect id={id} value={form.accounts.payoutBank} options={banks.filter((b) => b.id !== form.accounts.stripeClearing?.id)} empty="Don't record payouts" onChange={(v) => setForm({ ...form, accounts: { ...form.accounts, payoutBank: v } })} />}</Field>
            </div>
            {live && (
              <Callout tone="warn" title="This is the real company">
                <label className="check-inline">
                  <input type="checkbox" checked={liveOk} onChange={(e) => setLiveOk(e.target.checked)} /> I understand everything this app syncs goes into Hoffman's real books. The demo's sample customers would be sent too, so connect the live company only after the production app is running with real data.
                </label>
              </Callout>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Needs attention + activity
// ---------------------------------------------------------------------------
function AttentionPanel() {
  const { state, run } = useDemo();
  const issues = [...state.accounting.issues].sort((x, y) => (x.kind === y.kind ? y.at.localeCompare(x.at) : x.kind === "error" ? -1 : 1));
  const errors = issues.filter((i) => i.kind === "error").length;
  return (
    <Panel title="Needs attention" sub="Records QuickBooks didn't accept, and synced records someone should look at" actions={errors > 1 ? <Button size="sm" icon={faRotateRight} onClick={() => run(A.retrySync, {}, { success: "Retrying" })}>Retry all</Button> : undefined} flush>
      {issues.length === 0 ? (
        <div className="panel-body muted small">Nothing needs attention.</div>
      ) : (
        <ul className="list">
          {issues.map((i) => <IssueRow key={i.key} issue={i} />)}
        </ul>
      )}
    </Panel>
  );
}

function IssueRow({ issue: i }: { issue: SyncIssue }) {
  const { run } = useDemo();
  const recordKey = i.key.startsWith("check:") ? i.key.slice(6) : i.key;
  return (
    <li className="list-item" style={{ alignItems: "flex-start" }}>
      <div className="grow">
        <div className="list-title row wrap" style={{ gap: 6 }}>
          <Chip tone={i.kind === "error" ? "bad" : "warn"}>{i.kind === "error" ? "Not sent" : "Check"}</Chip> {i.label}
        </div>
        <div className="list-sub">{i.message}</div>
        <div className="muted small">
          {fmtInstant(i.at)}
          {i.attempts > 1 ? ` · ${i.attempts} tries` : ""}
          {i.retryAt ? ` · retries automatically after ${fmtInstant(i.retryAt)}` : ""}
        </div>
      </div>
      <div className="row wrap">
        {i.kind === "error" ? (
          <>
            <Button size="sm" icon={faRotateRight} onClick={() => run(A.retrySync, { key: i.key }, { success: "Retrying" })}>Retry</Button>
            <Button size="sm" variant="ghost" onClick={() => run(A.markSyncHandled, { key: recordKey, label: i.label }, { success: "Marked as handled in QuickBooks", sub: "The app won't send this record." })}>Handled in QuickBooks</Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => run(A.dismissSyncIssue, { key: i.key })}>Got it</Button>
        )}
      </div>
    </li>
  );
}

const OUTCOME: Record<SyncLogEntry["outcome"], { label: string; tone?: "ok" | "bad" | "info" }> = {
  created: { label: "Created", tone: "ok" },
  updated: { label: "Updated", tone: "info" },
  voided: { label: "Voided" },
  linked: { label: "Matched existing", tone: "info" },
  failed: { label: "Failed", tone: "bad" },
  skipped: { label: "Handled by hand" },
};

function SyncLogPanel() {
  const { state } = useDemo();
  const rows = state.accounting.log.slice(0, 25);
  return (
    <Panel title="Recent QuickBooks activity" flush>
      {rows.length === 0 ? (
        <Empty title="Nothing sent yet" />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>When</th><th>Record</th><th>Result</th><th>QuickBooks #</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="small">{fmtInstant(r.at)}</td>
                  <td>{r.label}{r.message && <div className="muted small">{r.message}</div>}</td>
                  <td><Chip tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Chip></td>
                  <td className="num">{r.remoteId ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
