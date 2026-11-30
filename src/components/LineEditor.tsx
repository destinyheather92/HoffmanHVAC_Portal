// Editable line items for quote drafts (local state) — catalog items or custom lines.

import { useState } from "react";
import { faPlus, faTrash, faBoxOpen } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import type { LineInput } from "../data/actions";
import { centsToInput, fmtMoney, lineAmount, parseMoney } from "../domain/money";
import { Button } from "../ui/components";
import { CatalogPicker } from "./MaterialsPanel";

export interface DraftLine extends LineInput {
  key: string;
  description: string;
  unit: string;
  unitPriceCents: number;
  taxable: boolean;
}

export function toDraft(l: { catalogItemId?: string; description: string; unit: string; quantity: number; unitPriceCents: number; taxable: boolean }): DraftLine {
  return { key: Math.random().toString(36).slice(2), catalogItemId: l.catalogItemId, description: l.description, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, taxable: l.taxable };
}

export function LineEditor({ lines, onChange }: { lines: DraftLine[]; onChange: (l: DraftLine[]) => void }) {
  const { state } = useDemo();
  const [pick, setPick] = useState(false);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const update = (key: string, patch: Partial<DraftLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <div className="stack-sm">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Description</th>
              <th style={{ width: 80 }}>Qty</th>
              <th style={{ width: 130 }}>Unit price</th>
              <th style={{ width: 70 }}>Taxable</th>
              <th className="r" style={{ width: 110 }}>Amount</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <td><input className="input input-sm" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} aria-label="Description" /></td>
                <td><input className="input input-sm num" type="number" min={0.25} step={0.25} value={l.quantity} onChange={(e) => update(l.key, { quantity: Number(e.target.value) })} aria-label="Quantity" /></td>
                <td>
                  <div className="money-input">
                    <input
                      className="input input-sm num"
                      inputMode="decimal"
                      value={prices[l.key] ?? centsToInput(l.unitPriceCents)}
                      onChange={(e) => {
                        setPrices((p) => ({ ...p, [l.key]: e.target.value }));
                        const c = parseMoney(e.target.value);
                        if (c !== null) update(l.key, { unitPriceCents: c });
                      }}
                      aria-label="Unit price"
                    />
                  </div>
                </td>
                <td><input type="checkbox" checked={l.taxable} onChange={(e) => update(l.key, { taxable: e.target.checked })} aria-label="Taxable" style={{ width: 18, height: 18, accentColor: "var(--brand)" }} /></td>
                <td className="r">{fmtMoney(lineAmount(l.unitPriceCents, l.quantity))}</td>
                <td><Button size="sm" variant="ghost" icon={faTrash} aria-label="Remove line" onClick={() => onChange(lines.filter((x) => x.key !== l.key))} /></td>
              </tr>
            ))}
            {lines.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">No lines yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="row wrap">
        <Button size="sm" icon={faPlus} onClick={() => onChange([...lines, { key: Math.random().toString(36).slice(2), description: "", unit: "each", quantity: 1, unitPriceCents: 0, taxable: false }])}>Custom line</Button>
        <Button size="sm" icon={faBoxOpen} onClick={() => setPick(true)}>From catalog</Button>
      </div>
      <CatalogPicker
        open={pick}
        title="Add from catalog"
        showPrices
        onClose={() => setPick(false)}
        onPick={(id, quantity) => {
          const c = state.catalog.find((x) => x.id === id)!;
          onChange([...lines, { key: Math.random().toString(36).slice(2), catalogItemId: c.id, description: c.name, unit: c.unit, quantity, unitPriceCents: c.priceCents, taxable: c.taxable }]);
          setPick(false);
        }}
      />
    </div>
  );
}
