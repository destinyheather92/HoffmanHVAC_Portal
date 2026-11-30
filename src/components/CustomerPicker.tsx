import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { faMagnifyingGlass, faPlus } from "@fortawesome/free-solid-svg-icons";
import type { AppState } from "../domain/state";
import type { ID } from "../domain/types";
import { Button, Icon } from "../ui/components";

/** Pick an existing customer once; everything else (properties, contacts, equipment) fills in from it. */
export function CustomerPicker({ state, value, onChange }: { state: AppState; value?: ID; onChange: (id: ID | undefined) => void }) {
  const [q, setQ] = useState("");
  const selected = value ? state.customers.find((c) => c.id === value) : undefined;
  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    return state.customers
      .filter((c) => {
        if (!term) return true;
        const props = state.properties.filter((p) => p.customerId === c.id);
        return [c.name, c.billing.phone, c.billing.email, ...props.map((p) => `${p.label} ${p.address.line1} ${p.address.city}`)].join(" ").toLowerCase().includes(term);
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 6);
  }, [q, state.customers, state.properties]);

  if (selected) {
    return (
      <div className="row-between check" style={{ cursor: "default" }}>
        <div>
          <div className="strong">{selected.name}</div>
          <div className="muted small">{selected.billing.phone} · {selected.billing.email}</div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onChange(undefined)}>Change</Button>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <div className="row">
        <Icon icon={faMagnifyingGlass} className="muted" />
        <input className="input" placeholder="Search name, phone or address" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search customers" />
      </div>
      <div className="stack-sm">
        {matches.map((c) => (
          <button key={c.id} type="button" className="check" onClick={() => onChange(c.id)} style={{ textAlign: "left", font: "inherit", color: "inherit" }}>
            <div>
              <div className="strong">{c.name}</div>
              <div className="muted small">
                {state.properties.filter((p) => p.customerId === c.id).map((p) => p.address.line1).join(" · ")}
              </div>
            </div>
          </button>
        ))}
        {matches.length === 0 && <p className="muted small">No match.</p>}
      </div>
      <Link to="/customers/new" className="link small">
        <Icon icon={faPlus} /> New customer
      </Link>
    </div>
  );
}
