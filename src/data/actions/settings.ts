// Session (demo role switcher), owner settings, service/material catalog, and the demo clock.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { CatalogItem, ID, Session, Settings } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { runDueReminders } from "../../domain/reminders";
import { ActionError, replace, type Ctx } from "./common";

/** Demo role switcher. Demonstrates access rules; it is NOT authentication. */
export function setSession(state: AppState, input: { session: Session }) {
  if (input.session.kind === "staff" && !byId(state.users, input.session.userId)) throw new ActionError("Unknown user.");
  if (input.session.kind === "customer" && !byId(state.customers, input.session.customerId)) throw new ActionError("Unknown customer.");
  return { ...state, session: input.session };
}

type SettingsPatch = { [K in keyof Settings]?: Partial<Settings[K]> };

export function updateSettings(state: AppState, input: { patch: SettingsPatch }) {
  requireCap(state, "manage-settings");
  const s = state.settings;
  const p = input.patch;
  const next: Settings = {
    business: { ...s.business, ...p.business },
    schedule: { ...s.schedule, ...p.schedule },
    agreements: { ...s.agreements, ...p.agreements },
    quotes: { ...s.quotes, ...p.quotes },
    invoices: { ...s.invoices, ...p.invoices },
    tax: { ...s.tax, ...p.tax },
    reminders: { ...s.reminders, ...p.reminders, jacobChannels: { ...s.reminders.jacobChannels, ...p.reminders?.jacobChannels } },
    payments: { ...s.payments, ...p.payments, venmo: { ...s.payments.venmo, ...p.payments?.venmo } },
  };
  if (!(next.tax.ratePct >= 0 && next.tax.ratePct < 30)) throw new ActionError("Enter a tax rate between 0 and 30%.");
  if (!(next.agreements.pricePerSystemCents > 0)) throw new ActionError("Agreement price must be more than $0.");
  if (!(next.invoices.overdueAfterDays >= 0)) throw new ActionError("Overdue days can't be negative.");
  if (!/^\d{2}:\d{2}$/.test(next.reminders.agendaTime)) throw new ActionError("Agenda time must look like 07:00.");
  return { ...state, settings: next };
}

export function addCatalogItem(state: AppState, input: Omit<CatalogItem, "id" | "archived">, ctx: Ctx) {
  requireCap(state, "manage-settings");
  if (!input.name.trim()) throw new ActionError("Name is required.");
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) throw new ActionError("Enter a valid price.");
  const item: CatalogItem = { ...input, id: ctx.id("cat"), name: input.name.trim(), archived: false };
  return { state: { ...state, catalog: [...state.catalog, item] }, result: { itemId: item.id } };
}

/** Changing a catalog item never changes quotes/invoices already created: they keep their own snapshot. */
export function updateCatalogItem(state: AppState, input: { itemId: ID; patch: Partial<Omit<CatalogItem, "id">> }) {
  requireCap(state, "manage-settings");
  if (input.patch.priceCents !== undefined && (!Number.isInteger(input.patch.priceCents) || input.patch.priceCents < 0)) throw new ActionError("Enter a valid price.");
  return { ...state, catalog: replace<CatalogItem>(state.catalog, input.itemId, input.patch) };
}

export function catalogItemInUse(state: AppState, itemId: ID): boolean {
  return (
    state.jobs.some((j) => j.materials.some((m) => m.catalogItemId === itemId)) ||
    state.invoices.some((i) => i.lineItems.some((l) => l.catalogItemId === itemId)) ||
    state.quotes.some((q) => q.versions.some((v) => v.lineItems.some((l) => l.catalogItemId === itemId)))
  );
}

/** Remove an unused item; items used on past jobs/documents are archived instead (history keeps its snapshot). */
export function removeCatalogItem(state: AppState, input: { itemId: ID }) {
  requireCap(state, "manage-settings");
  if (catalogItemInUse(state, input.itemId)) return { state: { ...state, catalog: replace(state.catalog, input.itemId, { archived: true }) }, result: { archived: true } };
  return { state: { ...state, catalog: state.catalog.filter((c) => c.id !== input.itemId) }, result: { archived: false } };
}

// ---------------------------------------------------------------------------
// Demo clock
// ---------------------------------------------------------------------------
export function advanceClock(state: AppState, input: { ms: number }) {
  if (!(input.ms > 0)) throw new ActionError("Time can only move forward in the demo.");
  return { ...state, clockOffsetMs: state.clockOffsetMs + input.ms };
}

export function resetClock(state: AppState) {
  return { ...state, clockOffsetMs: 0 };
}

export function runReminders(state: AppState, _input: Record<string, never>, ctx: Ctx) {
  const r = runDueReminders(state, ctx.now, ctx.id);
  return { state: r.state, result: { sent: r.sent } };
}
