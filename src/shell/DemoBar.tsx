import { useState } from "react";
import { faSliders, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import { fmtDate, fmtTime, fmtDuration } from "../domain/time";
import { Icon } from "../ui/components";
import DemoControls from "./DemoControls";

export default function DemoBar({ portal }: { portal?: boolean }) {
  const { state, nowLocal, storage } = useDemo();
  const [open, setOpen] = useState(false);
  const offsetMin = Math.round(state.clockOffsetMs / 60_000);
  return (
    <>
      <div className="demo-bar" role="note">
        <span className="demo-tag">Demo</span>
        <span className="demo-bar-text">
          {portal ? "Customer portal preview · " : ""}Fictional data · email, text, payments &amp; GPS are simulated · saved in this browser only
        </span>
        {!storage.ok && (
          <span className="demo-warn" title={storage.message}>
            <Icon icon={faTriangleExclamation} /> Not saved
          </span>
        )}
        <span className="demo-clock" title="Demo clock (America/New_York). Advance it in Demo controls.">
          {fmtDate(nowLocal.slice(0, 10), { weekday: true })} · {fmtTime(nowLocal.slice(11, 16))} ET
          {offsetMin > 0 && <span className="clock-offset"> +{fmtDuration(offsetMin)}</span>}
        </span>
        <button type="button" className="demo-controls-btn" onClick={() => setOpen(true)}>
          <Icon icon={faSliders} /> <span className="hide-xs">Demo controls</span>
        </button>
      </div>
      {!storage.ok && <div className="storage-banner" role="alert">{storage.message}</div>}
      <DemoControls open={open} onClose={() => setOpen(false)} />
    </>
  );
}
