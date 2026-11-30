// Portal conversations. Customers write inside their private portal; Destiny and Jacob see the
// same thread in the app, already linked to the customer/property/job. Email and text only
// *notify* that there's a new message and link back to the portal.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { Conversation, ID, Message, Notification } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { deliveriesFor, jacob } from "../../domain/reminders";
import { ActionError, replace, type Ctx } from "./common";

function author(state: AppState, customerId: ID): Message["author"] {
  if (state.session.kind === "customer") {
    if (state.session.customerId !== customerId) throw new ActionError("You can only message about your own account.");
    return { kind: "customer", customerId };
  }
  const user = requireCap(state, "view-messages");
  return { kind: "staff", userId: user.id };
}

function notify(state: AppState, convo: Conversation, msg: Message, ctx: Ctx): Notification[] {
  const customer = byId(state.customers, convo.customerId)!;
  const snippet = msg.body.length > 120 ? `${msg.body.slice(0, 117)}…` : msg.body;
  if (msg.author.kind === "customer") {
    // Owner inbox (in-app) for Destiny and Jacob, plus Jacob's chosen email/text channels.
    const inbox: Notification[] = state.users
      .filter((u) => u.role === "owner")
      .map((u) => ({ id: ctx.id("ntf"), kind: "portal-message" as const, channel: "in-app" as const, to: { name: u.name, address: "App inbox", kind: "staff" as const, id: u.id }, subject: `New portal message from ${customer.name}`, body: snippet, link: `/messages/${convo.id}`, at: ctx.now, status: "simulated" as const }));
    const boss = jacob(state);
    return [...inbox, ...deliveriesFor(state, { kind: "staff", id: boss.id, name: boss.name }, { kind: "portal-message", subject: `New portal message from ${customer.name}`, body: snippet, link: `/messages/${convo.id}` }, ctx.now, ctx.id)];
  }
  // Staff wrote: notify the customer only (never echo to the sender).
  return deliveriesFor(state, { kind: "customer", id: customer.id, name: customer.name }, { kind: "portal-message", subject: "New message from Hoffman HVAC", body: `${snippet}\n\nReply in your portal.`, link: `/portal/${customer.portalToken}/messages/${convo.id}` }, ctx.now, ctx.id);
}

export function startConversation(state: AppState, input: { customerId: ID; propertyId?: ID; jobId?: ID; subject: string; body: string }, ctx: Ctx) {
  const a = author(state, input.customerId);
  if (!input.body.trim()) throw new ActionError("Write a message.");
  if (input.propertyId && byId(state.properties, input.propertyId)?.customerId !== input.customerId) throw new ActionError("Property not found.");
  if (input.jobId && byId(state.jobs, input.jobId)?.customerId !== input.customerId) throw new ActionError("Job not found.");
  const readerKey = a.kind === "customer" ? "customer" : a.userId;
  const job = input.jobId ? byId(state.jobs, input.jobId) : undefined;
  const convo: Conversation = {
    id: ctx.id("cnv"),
    customerId: input.customerId,
    propertyId: input.propertyId ?? job?.propertyId,
    jobId: input.jobId,
    subject: input.subject.trim() || "Question",
    createdAt: ctx.now,
    lastMessageAt: ctx.now,
    readAt: { [readerKey]: ctx.now },
  };
  const msg: Message = { id: ctx.id("msg"), conversationId: convo.id, author: a, body: input.body.trim(), at: ctx.now };
  const next = { ...state, conversations: [...state.conversations, convo], messages: [...state.messages, msg] };
  return { state: { ...next, notifications: [...notify(next, convo, msg, ctx), ...next.notifications] }, result: { conversationId: convo.id } };
}

export function sendMessage(state: AppState, input: { conversationId: ID; body: string }, ctx: Ctx) {
  const convo = byId(state.conversations, input.conversationId);
  if (!convo) throw new ActionError("Conversation not found.");
  const a = author(state, convo.customerId);
  if (!input.body.trim()) throw new ActionError("Write a message.");
  const msg: Message = { id: ctx.id("msg"), conversationId: convo.id, author: a, body: input.body.trim(), at: ctx.now };
  const readerKey = a.kind === "customer" ? "customer" : a.userId;
  const updated = { ...convo, lastMessageAt: ctx.now, readAt: { ...convo.readAt, [readerKey]: ctx.now } };
  const next = { ...state, conversations: replace(state.conversations, convo.id, updated), messages: [...state.messages, msg] };
  return { ...next, notifications: [...notify(next, updated, msg, ctx), ...next.notifications] };
}

/** Email/text the customer their private portal link (simulated delivery). */
export function sendPortalLink(state: AppState, input: { customerId: ID }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const c = byId(state.customers, input.customerId);
  if (!c) throw new ActionError("Customer not found.");
  const notes = deliveriesFor(state, { kind: "customer", id: c.id, name: c.name }, { kind: "portal-link", subject: "Your Hoffman HVAC customer portal", body: "Use this private link to see your appointments, quotes, invoices and messages. No password needed — please don't share it.", link: `/portal/${c.portalToken}` }, ctx.now, ctx.id);
  return { state: { ...state, notifications: [...notes, ...state.notifications] }, result: { notificationIds: notes.map((n) => n.id) } };
}

export function markConversationRead(state: AppState, input: { conversationId: ID }, ctx: Ctx) {
  const convo = byId(state.conversations, input.conversationId);
  if (!convo) return state;
  let key: string;
  if (state.session.kind === "customer") {
    if (state.session.customerId !== convo.customerId) return state;
    key = "customer";
  } else key = state.session.userId;
  return { ...state, conversations: replace(state.conversations, convo.id, { readAt: { ...convo.readAt, [key]: ctx.now } }) };
}
