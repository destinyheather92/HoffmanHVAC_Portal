import type { ReactNode } from "react";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import { useDemo } from "../data/DemoProvider";
import { can, type Capability } from "../domain/permissions";
import { Empty, Icon, Button } from "../ui/components";

/** Demo-level route guard. Real enforcement happens on the server in production. */
export function RequireCap({ cap, children }: { cap: Capability; children: ReactNode }) {
  const { me } = useDemo();
  if (can(me, cap)) return <>{children}</>;
  return (
    <div className="panel" style={{ marginTop: 24 }}>
      <Empty
        title={
          <>
            <Icon icon={faLock} /> Not available in this view
          </>
        }
        action={<Button to="/">Back to Today</Button>}
      >
        {me?.name ?? "This person"} doesn't have access to this page. (In production the server enforces this; the demo hides it.)
      </Empty>
    </div>
  );
}
