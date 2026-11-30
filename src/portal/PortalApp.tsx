// Customer portal, opened from a private link (no password). Everything shown comes from
// `portalView` — this customer's customer-safe records only. In production the server builds
// this view after validating the link; the browser never receives anything else.

import { createContext, useContext, useEffect, useMemo } from "react";
import { NavLink, Route, Routes, useParams, Link, useNavigate } from "react-router-dom";
import { faHouse, faCalendarDays, faFileInvoiceDollar, faComments, faScrewdriverWrench, faPhone, faRightFromBracket } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import * as A from "../data/actions";
import { customerByToken, portalView, type PortalView } from "../domain/permissions";
import { Button, Empty, Icon } from "../ui/components";
import DemoBar from "../shell/DemoBar";
import { Logo } from "../shell/Logo";
import RoleSwitcher from "../shell/RoleSwitcher";
import { PortalHome, PortalAppointments, PortalBilling, PortalHomeInfo } from "./PortalPages";
import { PortalQuote, PortalInvoice } from "./PortalDocs";
import { PortalMessages } from "./PortalMessages";
import "./portal.css";

const PortalCtx = createContext<{ pv: PortalView; base: string } | null>(null);
export function usePortal() {
  const v = useContext(PortalCtx);
  if (!v) throw new Error("usePortal outside portal");
  return v;
}

export default function PortalApp() {
  const { token = "" } = useParams();
  const { state, now, run } = useDemo();
  const navigate = useNavigate();
  const customer = customerByToken(state, token);
  const isSession = customer && state.session.kind === "customer" && state.session.customerId === customer.id;

  // Opening the private link acts as that customer (demo stand-in for a secure link session).
  // Runs when the link is opened — not on every session change, so "Staff app" can leave cleanly.
  useEffect(() => {
    if (customer && !isSession) run(A.setSession, { session: { kind: "customer", customerId: customer.id } }, { quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const pv = useMemo(() => (customer ? portalView(state, customer.id, now) : undefined), [state, customer, now]);
  if (!customer || !pv) {
    return (
      <div className="portal">
        <DemoBar portal />
        <main className="portal-main">
          <Empty title="This link isn't valid">Ask Hoffman HVAC to send you a new portal link.</Empty>
        </main>
      </div>
    );
  }
  const base = `/portal/${token}`;
  const unread = pv.conversations.filter((c) => c.unread).length;
  const due = pv.invoices.filter((i) => i.balanceCents > 0).length + pv.quotes.filter((q) => q.status === "sent").length;
  const backToStaff = async () => {
    await run(A.setSession, { session: { kind: "staff", userId: "u-jacob" } });
    navigate("/");
  };

  return (
    <PortalCtx.Provider value={{ pv, base }}>
      <div className="portal">
        <DemoBar portal />
        <header className="portal-head">
          <div className="portal-head-inner">
            <Link to={base} aria-label="Portal home"><Logo /></Link>
            <div className="portal-who">
              <div className="strong">{pv.customer.name}</div>
              <div className="muted small">Private customer portal · no password needed</div>
            </div>
            <RoleSwitcher />
            <Button size="sm" variant="ghost" icon={faRightFromBracket} onClick={backToStaff} title="Demo: return to the staff app">Staff app</Button>
          </div>
          <nav className="portal-nav" aria-label="Portal">
            <NavLink end to={base} className={({ isActive }) => `portal-tab ${isActive ? "active" : ""}`}><Icon icon={faHouse} /> Home</NavLink>
            <NavLink to={`${base}/appointments`} className={({ isActive }) => `portal-tab ${isActive ? "active" : ""}`}><Icon icon={faCalendarDays} /> Visits</NavLink>
            <NavLink to={`${base}/billing`} className={({ isActive }) => `portal-tab ${isActive ? "active" : ""}`}><Icon icon={faFileInvoiceDollar} /> Billing{due ? <span className="badge">{due}</span> : null}</NavLink>
            <NavLink to={`${base}/messages`} className={({ isActive }) => `portal-tab ${isActive ? "active" : ""}`}><Icon icon={faComments} /> Messages{unread ? <span className="badge">{unread}</span> : null}</NavLink>
            <NavLink to={`${base}/home`} className={({ isActive }) => `portal-tab ${isActive ? "active" : ""}`}><Icon icon={faScrewdriverWrench} /> My equipment</NavLink>
          </nav>
        </header>
        <main className="portal-main">
          <Routes>
            <Route index element={<PortalHome />} />
            <Route path="appointments" element={<PortalAppointments />} />
            <Route path="billing" element={<PortalBilling />} />
            <Route path="quotes/:id" element={<PortalQuote />} />
            <Route path="invoices/:id" element={<PortalInvoice />} />
            <Route path="messages" element={<PortalMessages />} />
            <Route path="messages/:id" element={<PortalMessages />} />
            <Route path="home" element={<PortalHomeInfo />} />
          </Routes>
        </main>
        <footer className="portal-foot">
          <div className="strong">{state.settings.business.name}</div>
          <div>{state.settings.business.tagline}</div>
          <div><Icon icon={faPhone} /> {state.settings.business.phone} · {state.settings.business.email} · {state.settings.business.website}</div>
        </footer>
      </div>
    </PortalCtx.Provider>
  );
}
