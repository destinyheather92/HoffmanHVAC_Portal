import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { faUserPlus, faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import { agreementSummary } from "../data/selectors";
import { Button, Chip, Icon, PageHeader, Panel, Empty } from "../ui/components";

export default function Customers() {
  const { state, today } = useDemo();
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return state.customers
      .map((c) => ({ c, props: state.properties.filter((p) => p.customerId === c.id) }))
      .filter(({ c, props }) => !term || [c.name, c.billing.phone, c.billing.email, ...props.map((p) => `${p.label} ${p.address.line1} ${p.address.city}`)].join(" ").toLowerCase().includes(term))
      .sort((a, b) => a.c.name.localeCompare(b.c.name));
  }, [q, state.customers, state.properties]);

  return (
    <div className="stack">
      <PageHeader title="Customers" sub="One record per customer — extra addresses are properties, never duplicate customers." actions={<Button variant="primary" icon={faUserPlus} to="/customers/new">New customer</Button>} />
      <div className="toolbar">
        <Icon icon={faMagnifyingGlass} className="muted" />
        <input className="input" placeholder="Search name, phone, email or address" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" />
      </div>
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No customers match" />
        ) : (
          <ul className="list">
            {rows.map(({ c, props }) => {
              const agreements = state.agreements.filter((a) => a.customerId === c.id).map((a) => agreementSummary(state, a, today));
              return (
                <li key={c.id}>
                  <Link to={`/customers/${c.id}`} className="list-item">
                    <div className="grow">
                      <div className="list-title">{c.name} {c.kind === "commercial" && <Chip tone="info">Commercial</Chip>}</div>
                      <div className="list-sub">
                        {props.map((p) => `${p.label}: ${p.address.line1}, ${p.address.city}`).join(" · ")}
                      </div>
                    </div>
                    <div className="row wrap" style={{ justifyContent: "flex-end" }}>
                      {props.length > 1 && <Chip>{props.length} properties</Chip>}
                      {agreements.map((a, i) => (
                        <Chip key={i} tone={a.status === "active" ? "ok" : a.status === "awaiting-payment" ? "warn" : a.status.startsWith("renewal") ? "brand" : undefined}>Agreement · {a.statusLabel}</Chip>
                      ))}
                      <span className="muted small hide-xs">{c.billing.phone}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
