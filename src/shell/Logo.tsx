// Hoffman HVAC logo from hoffmanhvacllc.com (/logo.png: black artwork on transparent).
// On dark backgrounds it's inverted, the same way the website does it.

export function Logo({ onDark, compact }: { onDark?: boolean; compact?: boolean }) {
  return (
    <img
      src="/brand/hoffman-logo.png"
      alt="Hoffman HVAC, LLC"
      className={`logo ${compact ? "logo-compact" : ""}`}
      style={onDark ? { filter: "invert(1) brightness(1.6)" } : undefined}
      width={311}
      height={100}
    />
  );
}

/** Just the flame mark (left part of the logo), for tight spaces. */
export function LogoMark({ size = 36, onDark }: { size?: number; onDark?: boolean }) {
  return (
    <span
      className="logo-mark"
      aria-hidden="true"
      style={{ width: size, height: size, backgroundSize: `${(size / 0.22) | 0}px auto`, filter: onDark ? "invert(1) brightness(1.6)" : undefined }}
    />
  );
}
