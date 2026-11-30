// Demo-only role switcher. It demonstrates the access rules; it is not a login.

import { useNavigate } from "react-router-dom";
import { faUserGear } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import { setSession } from "../data/actions";
import { Icon } from "../ui/components";
import { useToast } from "../ui/Toast";

export default function RoleSwitcher() {
  const { state, run } = useDemo();
  const navigate = useNavigate();
  const toast = useToast();
  const value = state.session.kind === "staff" ? `staff:${state.session.userId}` : `customer:${state.session.customerId}`;

  const change = async (v: string) => {
    const [kind, id] = v.split(":");
    if (kind === "staff") {
      await run(setSession, { session: { kind: "staff", userId: id } });
      const u = state.users.find((x) => x.id === id)!;
      toast(`Now viewing as ${u.name}`, { sub: u.role === "field" ? "Field access: crew jobs, site info, own time. No prices or billing." : u.title });
      navigate("/");
    } else {
      const c = state.customers.find((x) => x.id === id)!;
      await run(setSession, { session: { kind: "customer", customerId: id } });
      navigate(`/portal/${c.portalToken}`);
    }
  };

  return (
    <label className="role-switch" title="Demo role switcher — shows what each person can see. Not real sign-in.">
      <Icon icon={faUserGear} />
      <span className="role-label">Viewing as</span>
      <select className="select role-select" value={value} onChange={(e) => change(e.target.value)} aria-label="Demo: view the app as">
        <optgroup label="Hoffman HVAC team">
          {state.users.map((u) => (
            <option key={u.id} value={`staff:${u.id}`}>
              {u.name} — {u.role === "owner" ? (u.fieldWorker ? "owner, field" : "owner, office") : "field"}
            </option>
          ))}
        </optgroup>
        <optgroup label="Customer portal (secure link)">
          {[...state.customers].sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
            <option key={c.id} value={`customer:${c.id}`}>
              {c.name}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}
