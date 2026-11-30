// Materials used on a job. Jordan picks items and quantities (no prices shown); owners see prices
// and decide billable vs included on the invoice.

import { useMemo, useState } from "react";
import { faMinus, faPlus, faTrash, faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import type { Job } from "../domain/types";
import { can } from "../domain/permissions";
import { fmtMoney, lineAmount } from "../domain/money";
import { Button, Icon, Modal } from "../ui/components";

export function MaterialsPanel({ job }: { job: Job }) {
  const { run, me } = useDemo();
  const [open, setOpen] = useState(false);
  const prices = can(me, "view-prices");
  const editable = can(me, "add-materials") && job.status !== "canceled" && job.billing !== "invoiced";

  return (
    <div className="stack-sm">
      {job.materials.length === 0 ? (
        <p className="muted small">No materials recorded.</p>
      ) : (
        <ul className="list" style={{ border: "1px solid var(--line)", borderRadius: "var(--radius)" }}>
          {job.materials.map((m) => (
            <li key={m.id} className="list-item">
              <div className="grow">
                <div className="list-title">{m.name}</div>
                <div className="list-sub">
                  {m.quantity} {m.unit}
                  {prices && ` · ${fmtMoney(m.unitPriceCents)} / ${m.unit} = ${fmtMoney(lineAmount(m.unitPriceCents, m.quantity))}`}
                </div>
              </div>
              {editable && (
                <div className="row">
                  <Button size="sm" icon={faMinus} aria-label="Less" disabled={m.quantity <= 1} onClick={() => run(A.setMaterialQuantity, { jobId: job.id, materialId: m.id, quantity: Math.max(1, m.quantity - 1) })} />
                  <span className="num strong" style={{ minWidth: 28, textAlign: "center" }}>{m.quantity}</span>
                  <Button size="sm" icon={faPlus} aria-label="More" onClick={() => run(A.setMaterialQuantity, { jobId: job.id, materialId: m.id, quantity: m.quantity + 1 })} />
                  <Button size="sm" variant="ghost" icon={faTrash} aria-label={`Remove ${m.name}`} onClick={() => run(A.removeMaterial, { jobId: job.id, materialId: m.id })} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <div>
          <Button icon={faPlus} onClick={() => setOpen(true)}>Add material</Button>
        </div>
      )}
      {prices && job.materials.length > 0 && <p className="muted small">Materials flow into the draft invoice. Owners choose billable or included when reviewing it.</p>}
      <CatalogPicker open={open} onClose={() => setOpen(false)} onPick={async (catalogItemId, quantity) => { if (await run(A.addMaterial, { jobId: job.id, catalogItemId, quantity })) setOpen(false); }} materialsOnly={!prices} showPrices={prices} />
    </div>
  );
}

export function CatalogPicker({ open, onClose, onPick, materialsOnly, showPrices, title = "Add material" }: { open: boolean; onClose: () => void; onPick: (catalogItemId: string, quantity: number) => void; materialsOnly?: boolean; showPrices: boolean; title?: string }) {
  const { state } = useDemo();
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const items = useMemo(
    () => state.catalog.filter((c) => !c.archived && (!materialsOnly || c.kind === "material") && c.name.toLowerCase().includes(q.trim().toLowerCase())),
    [state.catalog, q, materialsOnly]
  );
  return (
    <Modal open={open} onClose={onClose} title={title} sub="Tap Add. Adding the same item again increases its quantity.">
      <div className="stack-sm">
        <div className="row">
          <Icon icon={faMagnifyingGlass} className="muted" />
          <input className="input" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search catalog" />
        </div>
        <ul className="list" style={{ border: "1px solid var(--line)", borderRadius: "var(--radius)" }}>
          {items.map((c) => (
            <li key={c.id} className="list-item">
              <div className="grow">
                <div className="list-title">{c.name}</div>
                <div className="list-sub">
                  per {c.unit}
                  {showPrices && ` · ${fmtMoney(c.priceCents)}`}
                </div>
              </div>
              <input className="input input-sm num" style={{ width: 64 }} type="number" min={0.25} step={c.unit === "each" ? 1 : 0.5} value={qty[c.id] ?? 1} onChange={(e) => setQty((s) => ({ ...s, [c.id]: Number(e.target.value) }))} aria-label={`Quantity of ${c.name}`} />
              <Button size="sm" variant="primary" onClick={() => onPick(c.id, qty[c.id] ?? 1)}>Add</Button>
            </li>
          ))}
          {items.length === 0 && <li className="list-item muted">No matching items.</li>}
        </ul>
      </div>
    </Modal>
  );
}
