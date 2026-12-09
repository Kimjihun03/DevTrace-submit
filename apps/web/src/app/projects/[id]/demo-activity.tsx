import { listSelectableEvents } from '@/lib/devlogs';
import { eventLabels } from '@/lib/events/timeline';
import { DemoControls } from '../demo-controls';

export function DemoActivity({ projectId, events }: {
  projectId: string; events: Awaited<ReturnType<typeof listSelectableEvents>> | null;
}) {
  return <section aria-label="시뮬레이션 활동">
    <h2>시뮬레이션 활동</h2>
    {process.env.DEVTRACE_DEMO_ENABLED === 'true' && <DemoControls projectId={projectId} />}
    {events === null ? <p role="alert">시뮬레이션 활동을 불러오지 못했습니다.</p>
      : <ul>{events.map(row => <li key={row.id}>{eventLabels[row.kind] ?? row.kind} · 시뮬레이션</li>)}</ul>}
  </section>;
}
