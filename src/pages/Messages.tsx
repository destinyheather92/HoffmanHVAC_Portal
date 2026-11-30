import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { faPaperPlane, faPlus } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { byId } from "../domain/state";
import { fmtInstant } from "../domain/time";
import { unreadConversations } from "../data/selectors";
import { CustomerPicker } from "../components/CustomerPicker";
import { Button, Empty, Field, Modal, PageHeader, SimTag } from "../ui/components";

export default function Messages() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { state, me, run } = useDemo();
  const navigate = useNavigate();
  const [body, setBody] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const convos = [...state.conversations].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  const unread = new Set(me ? unreadConversations(state, me.id).map((c) => c.id) : []);
  const convo = id ? byId(state.conversations, id) : undefined;
  const msgs = convo ? state.messages.filter((m) => m.conversationId === convo.id).sort((a, b) => a.at.localeCompare(b.at)) : [];
  const newFor = params.get("new");

  useEffect(() => {
    if (convo && me && unread.has(convo.id)) run(A.markConversationRead, { conversationId: convo.id }, { quiet: true });
    endRef.current?.scrollIntoView({ block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convo?.id, msgs.length]);

  const send = async () => {
    if (!convo || !body.trim()) return;
    if (await run(A.sendMessage, { conversationId: convo.id, body }, { success: "Sent", sub: "The customer is notified by email/text with a link back to this conversation (simulated)." })) setBody("");
  };

  return (
    <div className="stack">
      <PageHeader title="Messages" sub="Customer conversations happen in their private portal. Email and text only notify — replies come back here." actions={<Button variant="primary" icon={faPlus} onClick={() => setParams({ new: "" })}>New conversation</Button>} />
      <div className={`inbox ${convo ? "has-thread" : ""}`}>
        <div className="inbox-list">
          {convos.length === 0 && <Empty title="No conversations" />}
          {convos.map((c) => {
            const customer = byId(state.customers, c.customerId)!;
            const last = state.messages.filter((m) => m.conversationId === c.id).sort((a, b) => b.at.localeCompare(a.at))[0];
            return (
              <Link key={c.id} to={`/messages/${c.id}`} className={`convo-item ${convo?.id === c.id ? "active" : ""}`}>
                <div className="row-between">
                  <span className="row strong">{unread.has(c.id) && <span className="unread-dot" aria-label="Unread" />}{customer.name}</span>
                  <span className="muted small">{fmtInstant(c.lastMessageAt)}</span>
                </div>
                <div className="small">{c.subject}</div>
                <div className="muted small" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{last?.body}</div>
              </Link>
            );
          })}
        </div>
        <div className="thread">
          {convo ? (
            <>
              <div className="thread-head">
                <div className="row-between wrap">
                  <div>
                    <Link to="/messages" className="back-link" style={{ marginBottom: 0 }}>← All</Link>
                    <div className="strong">{convo.subject}</div>
                    <div className="muted small">
                      <Link className="link" to={`/customers/${convo.customerId}`}>{byId(state.customers, convo.customerId)?.name}</Link>
                      {convo.propertyId && ` · ${byId(state.properties, convo.propertyId)?.label} (${byId(state.properties, convo.propertyId)?.address.line1})`}
                      {convo.jobId && <> · <Link className="link" to={`/jobs/${convo.jobId}`}>Job #{byId(state.jobs, convo.jobId)?.number}</Link></>}
                    </div>
                  </div>
                  <SimTag>Portal conversation</SimTag>
                </div>
              </div>
              <div className="thread-body">
                {msgs.map((m) => {
                  const mine = m.author.kind === "staff";
                  return (
                    <div key={m.id} className={`bubble ${mine ? "mine" : ""}`}>
                      {m.body}
                      <div className="bubble-meta">{m.author.kind === "staff" ? byId(state.users, m.author.userId)?.name : byId(state.customers, m.author.customerId)?.name} · {fmtInstant(m.at, { weekday: true })}</div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
              <div className="composer">
                <textarea className="textarea grow" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Reply…" aria-label="Reply" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }} />
                <Button variant="primary" icon={faPaperPlane} onClick={send} disabled={!body.trim()}>Send</Button>
              </div>
            </>
          ) : (
            <Empty title="Pick a conversation" />
          )}
        </div>
      </div>
      <NewConversation open={newFor !== null} presetCustomer={newFor || undefined} presetJob={params.get("job") || undefined} onClose={() => setParams({})} onCreated={(cid) => navigate(`/messages/${cid}`)} />
    </div>
  );
}

function NewConversation({ open, onClose, presetCustomer, presetJob, onCreated }: { open: boolean; onClose: () => void; presetCustomer?: string; presetJob?: string; onCreated: (id: string) => void }) {
  const { state, run } = useDemo();
  const [customerId, setCustomerId] = useState<string | undefined>(presetCustomer);
  const [about, setAbout] = useState<string>(presetJob ? `job:${presetJob}` : "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  useEffect(() => {
    if (open) {
      setCustomerId(presetCustomer);
      setAbout(presetJob ? `job:${presetJob}` : "");
      setSubject(presetJob ? byId(state.jobs, presetJob)?.title ?? "" : "");
      setBody("");
    }
  }, [open, presetCustomer, presetJob, state.jobs]);
  const properties = state.properties.filter((p) => p.customerId === customerId);
  const jobs = state.jobs.filter((j) => j.customerId === customerId && j.status !== "canceled");
  const create = async () => {
    const [kind, ref] = about.split(":");
    const r = await run(A.startConversation, { customerId: customerId!, propertyId: kind === "prop" ? ref : undefined, jobId: kind === "job" ? ref : undefined, subject, body }, { success: "Message sent", sub: "The customer gets an email/text link to the portal (simulated)." });
    if (r) {
      onClose();
      onCreated(r.conversationId);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="New conversation" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={faPaperPlane} disabled={!customerId || !body.trim()} onClick={create}>Send</Button></>}>
      <div className="stack">
        <Field label="Customer"><CustomerPicker state={state} value={customerId} onChange={setCustomerId} /></Field>
        {customerId && (
          <Field label="About">
            {(id) => (
              <select id={id} className="select" value={about} onChange={(e) => setAbout(e.target.value)}>
                <option value="">General</option>
                {properties.map((p) => <option key={p.id} value={`prop:${p.id}`}>Property: {p.label}</option>)}
                {jobs.map((j) => <option key={j.id} value={`job:${j.id}`}>Job #{j.number}: {j.title}</option>)}
              </select>
            )}
          </Field>
        )}
        <Field label="Subject">{(id) => <input id={id} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
        <Field label="Message">{(id) => <textarea id={id} className="textarea" value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}
