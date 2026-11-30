import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { faPaperPlane, faPlus } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { fmtInstant } from "../domain/time";
import { usePortal } from "./PortalApp";
import { Button, Empty, Field, Modal } from "../ui/components";

export function PortalMessages() {
  const { id } = useParams();
  const { pv, base } = usePortal();
  const { run } = useDemo();
  const navigate = useNavigate();
  const [body, setBody] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const convo = pv.conversations.find((c) => c.id === id);
  useEffect(() => {
    if (convo?.unread) run(A.markConversationRead, { conversationId: convo.id }, { quiet: true });
    endRef.current?.scrollIntoView({ block: "end" });
  }, [convo?.id, convo?.messages.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = [...pv.conversations].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));

  return (
    <div className="stack">
      <div className="row-between wrap">
        <h1 className="page-title display">Messages</h1>
        <Button variant="primary" icon={faPlus} onClick={() => setNewOpen(true)}>New message</Button>
      </div>
      <div className={`inbox ${convo ? "has-thread" : ""}`}>
        <div className="inbox-list">
          {sorted.length === 0 && <Empty title="No messages yet" />}
          {sorted.map((c) => (
            <Link key={c.id} to={`${base}/messages/${c.id}`} className={`convo-item ${convo?.id === c.id ? "active" : ""}`}>
              <div className="row strong">{c.unread && <span className="unread-dot" aria-label="Unread" />}{c.subject}</div>
              <div className="muted small">{c.propertyId ? pv.properties.find((p) => p.id === c.propertyId)?.label : "General"} · {fmtInstant(c.lastMessageAt)}</div>
            </Link>
          ))}
        </div>
        <div className="thread">
          {convo ? (
            <>
              <div className="thread-head">
                <Link to={`${base}/messages`} className="back-link" style={{ marginBottom: 0 }}>← All</Link>
                <div className="strong">{convo.subject}</div>
                <div className="muted small">{convo.propertyId ? `About ${pv.properties.find((p) => p.id === convo.propertyId)?.address.line1} — no need to repeat your address.` : "Hoffman HVAC"}</div>
              </div>
              <div className="thread-body">
                {convo.messages.map((m) => (
                  <div key={m.id} className={`bubble ${m.fromCustomer ? "mine" : ""}`}>
                    {m.body}
                    <div className="bubble-meta">{m.fromCustomer ? "You" : `${m.authorName} · Hoffman HVAC`} · {fmtInstant(m.at, { weekday: true })}</div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
              <div className="composer">
                <textarea className="textarea grow" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message…" aria-label="Message" />
                <Button variant="primary" icon={faPaperPlane} disabled={!body.trim()} onClick={async () => { if (await run(A.sendMessage, { conversationId: convo.id, body }, { success: "Sent", sub: "Hoffman HVAC will see it in their app." })) setBody(""); }}>Send</Button>
              </div>
            </>
          ) : (
            <Empty title="Pick a conversation" />
          )}
        </div>
      </div>
      <NewPortalMessage open={newOpen} onClose={() => setNewOpen(false)} onCreated={(cid) => navigate(`${base}/messages/${cid}`)} />
    </div>
  );
}

function NewPortalMessage({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { pv } = usePortal();
  const { run } = useDemo();
  const [about, setAbout] = useState(pv.properties.length === 1 ? `prop:${pv.properties[0].id}` : "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const upcomingJobs = pv.visits.filter((v) => v.status === "scheduled" || v.status === "needs-scheduling");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New message"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={faPaperPlane} disabled={!body.trim()} onClick={async () => {
        const [kind, ref] = about.split(":");
        const r = await run(A.startConversation, { customerId: pv.customer.id, propertyId: kind === "prop" ? ref : undefined, jobId: kind === "job" ? ref : undefined, subject: subject || "Question", body }, { success: "Message sent" });
        if (r) {
          setBody("");
          setSubject("");
          onClose();
          onCreated(r.conversationId);
        }
      }}>Send</Button></>}
    >
      <div className="stack">
        <Field label="What's it about?">
          {(id) => (
            <select id={id} className="select" value={about} onChange={(e) => setAbout(e.target.value)}>
              <option value="">General question</option>
              {pv.properties.map((p) => <option key={p.id} value={`prop:${p.id}`}>{p.label} — {p.address.line1}</option>)}
              {upcomingJobs.map((v) => <option key={v.id} value={`job:${v.jobId}`}>Visit: {v.title}</option>)}
            </select>
          )}
        </Field>
        <Field label="Subject">{(id) => <input id={id} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
        <Field label="Message">{(id) => <textarea id={id} className="textarea" value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}
