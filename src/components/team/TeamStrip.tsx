import { PanelRightOpen } from "lucide-react";
import type { Bundle } from "../../lib/bundles";
import { groupStatus, type TabStatus } from "../../lib/tabStatus";
import { StatusDot } from "../TabBar";

// In the place of a hidden team panel: brings it back, and shows that an agent needs the user.
export function TeamStrip({ team, statuses, onShow }: { team: Bundle; statuses: (TabStatus | undefined)[]; onShow: () => void }) {
  const status = groupStatus(statuses);
  return (
    <button className="team-strip" aria-label="Show the team panel" title={`Show the panel of ${team.name}`} onClick={onShow}>
      <PanelRightOpen size={15} />
      <span className="team-mark" style={{ background: team.color }} />
      {status === "waiting" && <StatusDot status={status} />}
      <span className="team-strip-name">{team.name}</span>
    </button>
  );
}
