// Shared UI components. Ported from the construction prototype's design system
// (Capstone/client/src/ui/components.jsx) to TypeScript, with HVAC-specific additions.

import { useEffect, useId, useRef, type ReactNode, type ComponentProps } from "react";
import { Link, NavLink } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { faXmark, faFlask, faLock, faCircleInfo, faTriangleExclamation, faCircleCheck, faCircleExclamation } from "@fortawesome/free-solid-svg-icons";
import type { Tone } from "../data/selectors";
import { fmtMoney } from "../domain/money";

export function Icon({ icon, ...props }: { icon: IconDefinition } & Omit<ComponentProps<typeof FontAwesomeIcon>, "icon">) {
  return <FontAwesomeIcon icon={icon} fixedWidth {...props} />;
}

type ButtonProps = {
  variant?: "default" | "primary" | "dark" | "ghost" | "danger" | "ok";
  size?: "sm" | "lg";
  icon?: IconDefinition;
  iconRight?: IconDefinition;
  block?: boolean;
  to?: string;
  href?: string;
  className?: string;
  children?: ReactNode;
} & Omit<ComponentProps<"button">, "className" | "children">;

export function Button({ variant = "default", size, icon, iconRight, block, to, href, className = "", children, ...props }: ButtonProps) {
  const cls = ["btn", variant !== "default" && `btn-${variant}`, size && `btn-${size}`, block && "btn-block", !children && icon && "btn-icon", className].filter(Boolean).join(" ");
  const content = (
    <>
      {icon && <Icon icon={icon} />}
      {children}
      {iconRight && <Icon icon={iconRight} />}
    </>
  );
  if (to) return <Link to={to} className={cls} aria-label={props["aria-label"]} title={props.title}>{content}</Link>;
  if (href) return <a href={href} className={cls} target="_blank" rel="noreferrer" aria-label={props["aria-label"]}>{content}</a>;
  return (
    <button type="button" className={cls} {...props}>
      {content}
    </button>
  );
}

export function Chip({ tone, children, className = "", title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={`chip ${tone ? `chip-${tone}` : ""} ${className}`} title={title}>
      {children}
    </span>
  );
}

export function SimTag({ children = "Simulated" }: { children?: ReactNode }) {
  return (
    <span className="sim" title="This demo never sends real emails or texts, charges money, or tracks real phones.">
      <Icon icon={faFlask} /> {children}
    </span>
  );
}

export function PrivateTag({ children = "Team only" }: { children?: ReactNode }) {
  return (
    <span className="private-tag" title="Never shown on invoices, PDFs or the customer portal.">
      <Icon icon={faLock} /> {children}
    </span>
  );
}

export function Panel({ title, sub, actions, children, flush, footer, className = "", id }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; flush?: boolean; footer?: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`panel ${className}`} id={id}>
      {(title || actions) && (
        <header className="panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="row wrap">{actions}</div>}
        </header>
      )}
      <div className={flush ? "panel-flush" : "panel-body"}>{children}</div>
      {footer && <footer className="panel-foot">{footer}</footer>}
    </section>
  );
}

export function Callout({ tone = "info", title, children, action }: { tone?: "info" | "warn" | "bad" | "ok"; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const icon = tone === "ok" ? faCircleCheck : tone === "bad" ? faCircleExclamation : tone === "warn" ? faTriangleExclamation : faCircleInfo;
  return (
    <div className={`callout ${tone === "info" ? "" : tone}`} role={tone === "bad" ? "alert" : undefined}>
      <Icon icon={icon} />
      <div className="callout-body">
        {title && <div className="strong">{title}</div>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ eyebrow, title, sub, actions, back }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        {back && (
          <Link to={back.to} className="back-link">
            ← {back.label}
          </Link>
        )}
        {eyebrow && <div className="micro page-eyebrow">{eyebrow}</div>}
        <h1 className="page-title display">{title}</h1>
        {sub && <div className="page-sub">{sub}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <p>{children}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count != null && <span className="count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />;
}

export function Tabs({ tabs }: { tabs: ({ to: string; end?: boolean; label: ReactNode; badge?: number } | { value: string; active: boolean; onClick: () => void; label: ReactNode; badge?: number })[] }) {
  return (
    <nav className="tabs" aria-label="Sections">
      {tabs.map((t) =>
        "to" in t ? (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
            {t.label}
            {t.badge ? <span className="badge">{t.badge}</span> : null}
          </NavLink>
        ) : (
          <button key={t.value} type="button" className={`tab ${t.active ? "active" : ""}`} onClick={t.onClick} aria-pressed={t.active}>
            {t.label}
            {t.badge ? <span className="badge">{t.badge}</span> : null}
          </button>
        )
      )}
    </nav>
  );
}

export function Field({ label, hint, error, children, className = "" }: { label?: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode | ((id: string) => ReactNode); className?: string }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={id}>{label}</label>}
      {typeof children === "function" ? children(id) : children}
      {error ? <div className="field-error">{error}</div> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

/** Native <dialog>: focus trapping, Esc to close and an accessible backdrop. */
export function Modal({ open, onClose, title, sub, children, footer, wide, drawer }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children?: ReactNode; footer?: ReactNode; wide?: boolean; drawer?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  if (!open) return <dialog ref={ref} className="dm-dialog" />;
  return (
    <dialog
      ref={ref}
      className={`dm-dialog ${wide ? "wide" : ""} ${drawer ? "dm-drawer" : ""}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-head">
        <div>
          <h2>{title}</h2>
          {sub && <div className="muted" style={{ marginTop: 4 }}>{sub}</div>}
        </div>
        <Button variant="ghost" icon={faXmark} onClick={onClose} aria-label="Close" />
      </div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-foot">{footer}</div>}
    </dialog>
  );
}

export function Money({ cents, className = "" }: { cents: number; className?: string }) {
  return <span className={`num ${className}`}>{fmtMoney(cents)}</span>;
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MoneyInput({ value, onChange, id, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; id?: string; placeholder?: string; autoFocus?: boolean }) {
  return (
    <div className="money-input">
      <input id={id} className="input num" inputMode="decimal" value={value} placeholder={placeholder ?? "0.00"} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
