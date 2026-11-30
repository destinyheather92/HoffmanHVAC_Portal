// Customers, properties and equipment. One customer can own many properties; billing contact is
// separate from service addresses. Edits update the shared record — jobs, invoices and visits
// reference it by ID, so nothing is re-created or duplicated.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { Address, Customer, HvacSystem, ID, Property } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { ActionError, replace, withActivity, type Ctx } from "./common";

export interface SystemInput {
  name: string;
  type: HvacSystem["type"];
  brand: string;
  model: string;
  serial: string;
  installDate?: string;
  warrantyStart?: string;
  warrantyEnd?: string;
  warrantyNotes?: string;
  installJobId?: ID;
}

export interface PropertyInput {
  label: string;
  address: Address;
  siteContact: { name: string; phone: string };
  team?: Property["team"];
  geo?: { lat: number; lng: number };
  systems?: SystemInput[];
}

export interface CustomerInput {
  name: string;
  kind: Customer["kind"];
  billing: Customer["billing"];
  notify?: Customer["notify"];
  teamNote?: string;
  properties: PropertyInput[];
}

/** No live geocoding in the demo: place new addresses at a stable simulated point near Columbia, SC. */
export function simulatedGeo(address: Address): { lat: number; lng: number } {
  const text = `${address.line1}|${address.city}|${address.zip}`.toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const a = ((h >>> 0) % 10000) / 10000;
  const b = (((h >>> 0) / 10000) % 10000) / 10000;
  return { lat: 33.95 + (a - 0.5) * 0.25, lng: -81.12 + (b - 0.5) * 0.3 };
}

function validateAddress(a: Address, where: string) {
  if (!a.line1.trim() || !a.city.trim() || !a.state.trim() || !a.zip.trim()) throw new ActionError(`${where}: street, city, state and ZIP are required.`);
}

function token(ctx: Ctx): string {
  return ctx.id("t").replace(/[^a-z0-9]/gi, "") + Math.random().toString(36).slice(2, 10);
}

function buildSystem(propertyId: ID, s: SystemInput, ctx: Ctx): HvacSystem {
  if (!s.name.trim()) throw new ActionError("Each system needs a name (e.g. “Upstairs heat pump”).");
  if (s.warrantyStart && s.warrantyEnd && s.warrantyEnd < s.warrantyStart) throw new ActionError("Warranty end date is before its start date.");
  return {
    id: ctx.id("sys"),
    propertyId,
    name: s.name.trim(),
    type: s.type,
    brand: s.brand.trim(),
    model: s.model.trim(),
    serial: s.serial.trim(),
    installDate: s.installDate || undefined,
    warrantyStart: s.warrantyStart || undefined,
    warrantyEnd: s.warrantyEnd || undefined,
    warrantyNotes: s.warrantyNotes?.trim() || undefined,
    installJobId: s.installJobId,
    documents: [],
    createdAt: ctx.now,
  };
}

function buildProperty(customerId: ID, p: PropertyInput, ctx: Ctx): { property: Property; systems: HvacSystem[] } {
  if (!p.label.trim()) throw new ActionError("Give each property a short name, like “Home” or “Rental on Elm St”.");
  validateAddress(p.address, p.label);
  const property: Property = {
    id: ctx.id("prop"),
    customerId,
    label: p.label.trim(),
    address: p.address,
    geo: p.geo ?? simulatedGeo(p.address),
    siteContact: p.siteContact,
    team: p.team ?? {},
    createdAt: ctx.now,
  };
  return { property, systems: (p.systems ?? []).map((s) => buildSystem(property.id, s, ctx)) };
}

export function createCustomer(state: AppState, input: CustomerInput, ctx: Ctx) {
  requireCap(state, "manage-customers");
  if (!input.name.trim()) throw new ActionError("Customer name is required.");
  if (!input.billing.phone.trim() && !input.billing.email.trim()) throw new ActionError("Add a phone number or email for the billing contact.");
  validateAddress(input.billing.address, "Billing address");
  if (input.properties.length === 0) throw new ActionError("Add at least one service property.");
  const dupe = state.customers.find((c) => c.name.trim().toLowerCase() === input.name.trim().toLowerCase() && (c.billing.phone === input.billing.phone || c.billing.email.toLowerCase() === input.billing.email.toLowerCase()));
  if (dupe) throw new ActionError(`${dupe.name} already exists. Add the new address as another property instead of a second customer.`);

  const customer: Customer = {
    id: ctx.id("cus"),
    name: input.name.trim(),
    kind: input.kind,
    billing: { ...input.billing, contactName: input.billing.contactName.trim() || input.name.trim() },
    notify: input.notify ?? { email: true, sms: true },
    portalToken: token(ctx),
    teamNote: input.teamNote?.trim() || undefined,
    createdAt: ctx.now,
  };
  const built = input.properties.map((p) => buildProperty(customer.id, p, ctx));
  let next: AppState = {
    ...state,
    customers: [...state.customers, customer],
    properties: [...state.properties, ...built.map((b) => b.property)],
    systems: [...state.systems, ...built.flatMap((b) => b.systems)],
  };
  next = withActivity(next, ctx, `added customer ${customer.name}`, { customerId: customer.id });
  return { state: next, result: { customerId: customer.id, propertyIds: built.map((b) => b.property.id), systemIds: built.map((b) => b.systems.map((s) => s.id)) } };
}

export function updateCustomer(state: AppState, input: { customerId: ID; patch: Partial<Pick<Customer, "name" | "kind" | "billing" | "notify" | "teamNote">> }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const c = byId(state.customers, input.customerId);
  if (!c) throw new ActionError("Customer not found.");
  if (input.patch.billing) validateAddress(input.patch.billing.address, "Billing address");
  const next = { ...state, customers: replace(state.customers, c.id, { ...input.patch }) };
  return withActivity(next, ctx, `updated ${c.name}'s details`, { customerId: c.id });
}

export function addProperty(state: AppState, input: { customerId: ID; property: PropertyInput }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const c = byId(state.customers, input.customerId);
  if (!c) throw new ActionError("Customer not found.");
  const built = buildProperty(c.id, input.property, ctx);
  const next = { ...state, properties: [...state.properties, built.property], systems: [...state.systems, ...built.systems] };
  return { state: withActivity(next, ctx, `added property ${built.property.label} for ${c.name}`, { customerId: c.id }), result: { propertyId: built.property.id } };
}

export function updateProperty(state: AppState, input: { propertyId: ID; patch: Partial<Pick<Property, "label" | "address" | "siteContact" | "team">> }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const p = byId(state.properties, input.propertyId);
  if (!p) throw new ActionError("Property not found.");
  if (input.patch.address) validateAddress(input.patch.address, "Property address");
  const geo = input.patch.address && input.patch.address.line1 !== p.address.line1 ? simulatedGeo(input.patch.address) : p.geo;
  const next = { ...state, properties: replace(state.properties, p.id, { ...input.patch, geo }) };
  return withActivity(next, ctx, `updated property ${p.label}`, { customerId: p.customerId });
}

export function addSystem(state: AppState, input: { propertyId: ID; system: SystemInput }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const p = byId(state.properties, input.propertyId);
  if (!p) throw new ActionError("Property not found.");
  const sys = buildSystem(p.id, input.system, ctx);
  const next = { ...state, systems: [...state.systems, sys] };
  return { state: withActivity(next, ctx, `added equipment ${sys.name} at ${p.label}`, { customerId: p.customerId }), result: { systemId: sys.id } };
}

export function updateSystem(state: AppState, input: { systemId: ID; patch: Partial<SystemInput> & { retired?: boolean } }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const s = byId(state.systems, input.systemId);
  if (!s) throw new ActionError("Equipment not found.");
  const merged = { ...s, ...input.patch };
  if (merged.warrantyStart && merged.warrantyEnd && merged.warrantyEnd < merged.warrantyStart) throw new ActionError("Warranty end date is before its start date.");
  const clean = Object.fromEntries(Object.entries(input.patch).map(([k, v]) => [k, v === "" ? undefined : v]));
  const next = { ...state, systems: replace(state.systems, s.id, clean as Partial<HvacSystem>) };
  return withActivity(next, ctx, `updated equipment ${s.name}`, {});
}

export function addSystemDocument(state: AppState, input: { systemId: ID; name: string; photoId?: ID }, ctx: Ctx) {
  requireCap(state, "manage-customers");
  const s = byId(state.systems, input.systemId);
  if (!s) throw new ActionError("Equipment not found.");
  if (!input.name.trim()) throw new ActionError("Name the document (e.g. “Warranty registration”).");
  return { ...state, systems: replace(state.systems, s.id, { documents: [...s.documents, { id: ctx.id("doc"), name: input.name.trim(), photoId: input.photoId, addedAt: ctx.now }] }) };
}
