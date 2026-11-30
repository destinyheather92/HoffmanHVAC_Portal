// Record a payment the business received (cash, check, Venmo, Cash App, other).
// This records receipt only — it never charges anyone.

import { useEffect, useState } from "react";
import { faMoneyBillWave } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { PaymentMethod, PaymentTarget } from "../domain/types";
import { centsToInput, fmtMoney, parseMoney } from "../domain/money";
import { validateManualPayment, PAYMENT_METHOD_LABEL } from "../domain/billing";
import { Button, Callout, Field, Modal, MoneyInput } from "../ui/components";

const METHODS: PaymentMethod[] = ["check", "cash", "venmo", "cash-app", "other"];

export function PaymentForm({ open, onClose, target, balanceCents, title = "Record a payment" }: { open: boolean; onClose: () => void; target: PaymentTarget; balanceCents: number; title?: string }) {
  const { run, today, me } = useDemo();
  const [method, setMethod] = useState<PaymentMethod>("check");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [checkNumber, setCheckNumber] = useState("");
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (open) {
      setMethod("check");
      setAmount(centsToInput(balanceCents));
      setDate(today);
      setCheckNumber("");
      setReference("");
      setTried(false);
    }
  }, [open, balanceCents, today]);
  const cents = parseMoney(amount) ?? 0;
  const errors = validateManualPayment({ amountCents: cents, method, receivedOn: date, checkNumber, reference }, balanceCents);

  const submit = async () => {
    setTried(true);
    if (errors.length) return;
    const r = await run(A.recordPayment, { target, amountCents: cents, method, receivedOn: date, checkNumber, reference }, { success: `${fmtMoney(cents)} ${PAYMENT_METHOD_LABEL[method].toLowerCase()} recorded`, sub: `Recorded by ${me?.name}.` });
    if (r) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      sub={`Still owed: ${fmtMoney(balanceCents)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={faMoneyBillWave} onClick={submit}>Record payment</Button>
        </>
      }
    >
      <div className="stack">
        <Field label="How was it paid?">
          <div className="choice-row">
            {METHODS.map((m) => (
              <button key={m} type="button" className="choice" aria-pressed={method === m} onClick={() => setMethod(m)}>
                {PAYMENT_METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </Field>
        <div className="form-grid">
          <Field label="Amount received">{(id) => <MoneyInput id={id} value={amount} onChange={setAmount} />}</Field>
          <Field label="Date received">{(id) => <input id={id} type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />}</Field>
          {method === "check" && <Field label="Check number (required)">{(id) => <input id={id} className="input" inputMode="numeric" value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} autoFocus />}</Field>}
          {method !== "cash" && method !== "check" && (
            <Field label={method === "other" ? "Reference (required)" : "Reference (optional)"} hint={method === "venmo" ? "e.g. Venmo note or sender name" : undefined}>
              {(id) => <input id={id} className="input" value={reference} onChange={(e) => setReference(e.target.value)} />}
            </Field>
          )}
        </div>
        {tried && errors.length > 0 && <Callout tone="bad" title={errors[0]}>{errors.length > 1 ? errors.slice(1).join(" ") : null}</Callout>}
        <p className="muted small">Recorded by {me?.name}. This records money you already received — it doesn't charge the customer.</p>
      </div>
    </Modal>
  );
}
