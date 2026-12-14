import type { CrewEvent } from "../types";
import { WorkLog } from "./chat/WorkLog";

export { WorkLog, WorkLogRow } from "./chat/WorkLog";

export function LiveToolCalls({ events }: { events: CrewEvent[] | undefined }) {
  return <WorkLog events={events} active={true} />;
}

export function CollapsedToolCalls({
  events,
  fetched,
  onEnsureLoaded,
}: {
  events: CrewEvent[] | undefined;
  fetched: boolean;
  onEnsureLoaded: () => void;
}) {
  return (
    <WorkLog
      events={events}
      active={false}
      fetched={fetched}
      onEnsureLoaded={onEnsureLoaded}
    />
  );
}
