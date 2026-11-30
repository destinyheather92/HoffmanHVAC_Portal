// Staff app frame: demo banner, sidebar (desktop), bottom navigation (phone), role switcher.
// Navigation adapted from the construction prototype's DemoShell (Capstone/client/src/demo/shell).

import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, Link } from "react-router-dom";
import { faSun, faCalendarDays, faUsers, faFileInvoiceDollar, faComments, faClock, faGear, faEllipsis, faXmark } from "@fortawesome/free-solid-svg-icons";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { useDemo } from "../data/DemoProvider";
import { can, type Capability } from "../domain/permissions";
import { unreadConversations, readyToInvoice } from "../data/selectors";
import { Icon } from "../ui/components";
import DemoBar from "./DemoBar";
import RoleSwitcher from "./RoleSwitcher";
import { Logo } from "./Logo";

interface NavItem {
  to: string;
  label: string;
  icon: IconDefinition;
  cap?: Capability;
  end?: boolean;
  badge?: number;
}

export default function AppShell() {
  const { state, me } = useDemo();
  const location = useLocation();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [location.pathname]);
  useEffect(() => {
    document.title = `${me?.name ?? "Hoffman HVAC"} · Hoffman HVAC (demo)`;
  }, [me?.name]);

  if (state.session.kind === "customer") {
    const c = state.customers.find((x) => x.id === (state.session as { customerId: string }).customerId);
    return (
      <div className="app-root">
        <DemoBar />
        <main className="content" style={{ margin: "0 auto" }}>
          <div className="panel panel-body stack-sm" style={{ marginTop: 24 }}>
            <h1 className="page-title display">You're viewing as a customer</h1>
            <p>{c?.name} can only see their own portal. Switch to a team member to use the staff app.</p>
            <div className="row wrap">
              {c && <Link className="btn btn-primary" to={`/portal/${c.portalToken}`}>Open {c.name.split(" ")[0]}'s portal</Link>}
              <RoleSwitcher />
            </div>
          </div>
        </main>
      </div>
    );
  }
  const unread = me ? unreadConversations(state, me.id).length : 0;
  const ready = readyToInvoice(state).length;
  const items: NavItem[] = [
    { to: "/", label: "Today", icon: faSun, end: true },
    { to: "/schedule", label: "Schedule", icon: faCalendarDays },
    { to: "/customers", label: "Customers", icon: faUsers, cap: "view-all-customers" },
    { to: "/billing", label: "Billing", icon: faFileInvoiceDollar, cap: "manage-billing", badge: ready },
    { to: "/messages", label: "Messages", icon: faComments, cap: "view-messages", badge: unread },
    { to: "/time", label: "Time", icon: faClock },
  ].filter((n) => !n.cap || can(me, n.cap as Capability)) as NavItem[];
  const isOwner = can(me, "manage-settings");
  const primary = isOwner ? items.filter((i) => ["/", "/schedule", "/customers", "/billing"].includes(i.to)) : items;
  const overflow = isOwner ? items.filter((i) => !primary.includes(i)) : [];
  const overflowBadge = overflow.reduce((a, i) => a + (i.badge ?? 0), 0);

  return (
    <div className="app-root">
      <DemoBar />
      <div className="app">
        <aside className="sidebar" aria-label="Main navigation">
          <Link to="/" className="brand" aria-label="Hoffman HVAC — Today">
            <Logo onDark />
          </Link>
          <nav className="side-nav">
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `side-link ${isActive ? "active" : ""}`}>
                <Icon icon={item.icon} />
                <span>{item.label}</span>
                {item.badge ? <span className="side-badge">{item.badge}</span> : null}
              </NavLink>
            ))}
          </nav>
          <div className="side-bottom">
            {isOwner && (
              <NavLink to="/settings" className={({ isActive }) => `side-link ${isActive ? "active" : ""}`}>
                <Icon icon={faGear} />
                <span>Settings</span>
              </NavLink>
            )}
            <div className="side-note">Built for Hoffman HVAC by Destiny. Demo only — not connected to Jobber.</div>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <Link to="/" className="topbar-brand" aria-label="Hoffman HVAC — Today">
              <Logo compact />
            </Link>
            <div className="topbar-spacer" />
            <RoleSwitcher />
          </header>
          <main className="content" id="main">
            <Outlet />
          </main>
        </div>
      </div>

      <nav className="bottom-nav" aria-label="Quick navigation">
        {primary.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `bottom-link ${isActive ? "active" : ""}`}>
            <span className="bottom-icon">
              <Icon icon={item.icon} />
              {item.badge ? <span className="dot-badge">{item.badge}</span> : null}
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
        {overflow.length > 0 && (
          <button type="button" className={`bottom-link ${more ? "active" : ""}`} onClick={() => setMore((m) => !m)} aria-expanded={more}>
            <span className="bottom-icon">
              <Icon icon={more ? faXmark : faEllipsis} />
              {overflowBadge ? <span className="dot-badge">{overflowBadge}</span> : null}
            </span>
            <span>More</span>
          </button>
        )}
      </nav>
      {more && (
        <div className="more-sheet" role="menu">
          {[...overflow, ...(isOwner ? [{ to: "/settings", label: "Settings", icon: faGear } as NavItem] : [])].map((item) => (
            <NavLink key={item.to} to={item.to} className="more-link" role="menuitem">
              <Icon icon={item.icon} /> {item.label}
              {item.badge ? <span className="badge">{item.badge}</span> : null}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}
