// Shows simulated emails/texts exactly as they'd be delivered, with the invoice PDF attachment
// downloadable. Nothing is actually sent in the demo.

import { faEnvelope, faCommentSms, faFilePdf, faInbox, faArrowUpRightFromSquare } from "@fortawesome/free-solid-svg-icons";
import { useNavigate } from "react-router-dom";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { Notification } from "../domain/types";
import { fmtInstant } from "../domain/time";
import { downloadInvoicePdf } from "../pdf/invoicePdf";
import { Icon, SimTag, Button } from "../ui/components";

export function SimulatedMessage({ n }: { n: Notification }) {
  const { state, today, run } = useDemo();
  const navigate = useNavigate();
  const from = n.to.kind === "customer" ? `${state.settings.business.name} <${state.settings.business.email}>` : "Hoffman HVAC app";
  const openLink = async () => {
    if (!n.link) return;
    if (n.link.startsWith("/portal/")) {
      const token = n.link.split("/")[2];
      const c = state.customers.find((x) => x.portalToken === token);
      if (c) await run(A.setSession, { session: { kind: "customer", customerId: c.id } });
    }
    navigate(n.link);
  };
  return (
    <div className="email-preview">
      <div className="email-head">
        <div className="row-between wrap">
          <span className="row">
            <Icon icon={n.channel === "email" ? faEnvelope : n.channel === "sms" ? faCommentSms : faInbox} />
            <strong>{n.channel === "email" ? "Email" : n.channel === "sms" ? "Text message" : "App inbox"}</strong>
            <SimTag>Simulated — not sent</SimTag>
          </span>
          <span className="muted small">{fmtInstant(n.at, { weekday: true })}</span>
        </div>
        {n.channel === "email" && <div className="small" style={{ marginTop: 4 }}><span className="muted">From:</span> {from}</div>}
        <div className="small"><span className="muted">To:</span> {n.to.name} &lt;{n.to.address}&gt;</div>
        {n.channel !== "sms" && <div className="small"><span className="muted">Subject:</span> <strong>{n.subject}</strong></div>}
      </div>
      <div className="email-body">
        {n.channel === "sms" ? `${n.subject}. ${n.body}` : n.body}
        {n.link && (
          <div style={{ marginTop: 10 }}>
            <Button size="sm" variant="ghost" iconRight={faArrowUpRightFromSquare} onClick={openLink}>{n.link.startsWith("/portal/") ? "Open the customer's portal link" : "Open"}</Button>
          </div>
        )}
        {n.attachment && (
          <div style={{ marginTop: 10 }}>
            <button type="button" className="attachment" onClick={() => downloadInvoicePdf(state, n.attachment!.invoiceId, today)}>
              <Icon icon={faFilePdf} /> {n.attachment.name} — download
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
