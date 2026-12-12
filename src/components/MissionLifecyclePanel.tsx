import { MISSION_META, MISSION_ORDER } from '../data/missions';
import type { MissionId, MissionParamMap } from '../types/mission';

interface MissionLifecyclePanelProps {
  activeMission: MissionId;
  paramsByMission: MissionParamMap;
  nowMs: number;
  sessionSeconds: number;
  solarFlareActive?: boolean;
  onSelectMission: (id: MissionId) => void;
}

function formatUtcTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${days.toLocaleString()}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(
    2,
    '0'
  )}m ${String(secs).padStart(2, '0')}s`;
}

export function MissionLifecyclePanel({
  activeMission,
  paramsByMission,
  nowMs,
  sessionSeconds,
  solarFlareActive = false,
  onSelectMission,
}: MissionLifecyclePanelProps) {
  const activeMeta = MISSION_META[activeMission];
  const activeParams = paramsByMission[activeMission];
  const activeFindingIndex = Math.floor(sessionSeconds / 5) % activeMeta.scienceFindings.length;
  const activeRateScale = Math.max(0.4, (activeParams.gain - 30) / 11.2) * (solarFlareActive ? 0.58 : 1);
  const activeRateKbps = Math.round(activeMeta.collectionRateKbps * activeRateScale);

  return (
    <section
      aria-label="Spacecraft Launch, Destruction ETA, and Real-Time Collected Info"
      className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div>
          <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Spacecraft Lifecycle &amp; Real-Time Collected Info
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Live launch elapsed time, scheduled decommission / destruction countdown, and streaming science payload acquisition.
          </p>
        </div>
        <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
          UTC CLOCK · {new Date(nowMs).toISOString().replace('T', ' ').slice(0, 19)}Z
        </span>
      </div>

      {/* Separate Columns Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-md">
              <th className="py-gutter-sm pr-gutter-lg whitespace-nowrap">Spacecraft</th>
              <th className="py-gutter-sm pr-gutter-lg whitespace-nowrap">Launch Time</th>
              <th className="py-gutter-sm pr-gutter-lg whitespace-nowrap">When Will It Destroy (EOL)</th>
              <th className="py-gutter-sm whitespace-nowrap">Collected Info (Real-Time)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
            {MISSION_ORDER.map((id, idx) => {
              const meta = MISSION_META[id];
              const mp = paramsByMission[id];
              const isSelected = id === activeMission;

              const launchMs = Date.parse(meta.launchIso);
              const destroyMs = Date.parse(meta.destroyIso);
              const elapsedMs = Math.max(0, nowMs - launchMs);
              // Higher cryo temp or solar flare marginally accelerates consumable depletion preview
              const thermalWearMs = Math.max(0, (mp.cryo - 3.4) * 86400 * 1000 * 12);
              const remainingMs = Math.max(0, destroyMs - nowMs - thermalWearMs);

              const rateFactor = Math.max(0.4, (mp.gain - 30) / 11.2) * (solarFlareActive ? 0.58 : 1);
              const effectiveKbps = Math.round(meta.collectionRateKbps * rateFactor);
              // Continuous real-time collected GB calculation
              const liveCollectedGb =
                meta.baseDataGb + (sessionSeconds * effectiveKbps) / (8 * 1024 * 1024) + (sessionSeconds * 0.0018);

              const findingIdx =
                (Math.floor(sessionSeconds / 5) + idx) % meta.scienceFindings.length;
              const liveObservation = solarFlareActive && isSelected
                ? '▲ EM flare burst logged — buffering science frame checksums'
                : meta.scienceFindings[findingIdx];

              return (
                <tr
                  key={id}
                  onClick={() => onSelectMission(id)}
                  className={`transition-colors duration-state-change cursor-pointer ${
                    isSelected
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container'
                      : 'hover:bg-light-surface-container/70 dark:hover:bg-dark-surface-container-high/50'
                  }`}
                >
                  {/* Column 1: Spacecraft */}
                  <td className="py-gutter-md pr-gutter-lg align-top whitespace-nowrap">
                    <div className="flex flex-col gap-0.5">
                      <span
                        className={`font-headline text-title-md ${
                          isSelected
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-on-surface dark:text-dark-on-surface'
                        }`}
                      >
                        {id}
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {mp.orbit} · {meta.tagCode}
                      </span>
                    </div>
                  </td>

                  {/* Column 2: Launch Time */}
                  <td className="py-gutter-md pr-gutter-lg align-top whitespace-nowrap">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                        {formatUtcTimestamp(meta.launchIso)}
                      </span>
                      <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
                        MET T+ {formatDuration(elapsedMs)}
                      </span>
                    </div>
                  </td>

                  {/* Column 3: When Will It Destroy / EOL */}
                  <td className="py-gutter-md pr-gutter-lg align-top whitespace-nowrap">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono text-mono-md text-light-secondary dark:text-dark-secondary tabular-nums">
                        {formatUtcTimestamp(meta.destroyIso)}
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        In {formatDuration(remainingMs)} · {meta.disposalMethod}
                      </span>
                    </div>
                  </td>

                  {/* Column 4: Collected Info (Real-Time) */}
                  <td className="py-gutter-md align-top min-w-[260px]">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-mono-md tabular-nums">
                        <span className="text-light-on-surface dark:text-dark-on-surface font-semibold">
                          {liveCollectedGb.toFixed(4)} GB
                        </span>
                        <span aria-hidden="true" className="text-light-outline dark:text-dark-outline">
                          ·
                        </span>
                        <span className="text-light-primary dark:text-dark-primary text-mono-sm">
                          {effectiveKbps.toLocaleString()} kbps
                        </span>
                        <span aria-hidden="true" className="text-light-outline dark:text-dark-outline">
                          ·
                        </span>
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-mono-sm">
                          {meta.primaryInstrument}
                        </span>
                      </div>
                      <span
                        className={`font-body text-body-sm ${
                          solarFlareActive && isSelected
                            ? 'text-warning dark:text-dark-secondary'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        {liveObservation}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Real-Time Collected Intelligence Strip for Selected Spacecraft */}
      <div className="p-gutter-md rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Active Payload Stream · {activeMission} ({activeMeta.primaryInstrument})
          </span>
          <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface truncate">
            {solarFlareActive
              ? '▲ Solar flare packet retry buffer active — error-correction parity engaged'
              : activeMeta.scienceFindings[activeFindingIndex]}
          </span>
        </div>
        <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums whitespace-nowrap shrink-0">
          +{activeRateKbps.toLocaleString()} kbps live
        </span>
      </div>
    </section>
  );
}
