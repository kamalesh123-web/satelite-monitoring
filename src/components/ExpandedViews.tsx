import { MISSION_DEFAULTS, MISSION_META, MISSION_ORDER } from '../data/missions';
import type {
  MissionId,
  MissionParamMap,
  MissionParams,
  SyncLogEntry,
  TelemetrySample,
} from '../types/mission';
import { SnrBerTrendChart } from './SnrBerTrendChart';
import { TelemetryCards } from './TelemetryCards';
import { TelemetryWaveform } from './TelemetryWaveform';

interface MissionParamsExpandedViewProps {
  activeMission: MissionId;
  paramsByMission: MissionParamMap;
  onSelectMission: (id: MissionId) => void;
  onUpdateParam: (
    key: 'inclination' | 'velocity' | 'cryo' | 'gain' | 'yawTrim' | 'pitchTrim' | 'rollTrim',
    value: number
  ) => void;
  onResetMissionDefaults: () => void;
  onCommit: () => void;
}

export function MissionParamsExpandedView({
  activeMission,
  paramsByMission,
  onSelectMission,
  onUpdateParam,
  onResetMissionDefaults,
  onCommit,
}: MissionParamsExpandedViewProps) {
  const cur = paramsByMission[activeMission];
  const def = MISSION_DEFAULTS[activeMission];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-gutter-lg items-stretch">
        {/* Expanded Orbital & Attitude Calibration */}
        <article className="xl:col-span-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-lg">
          <header className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div>
              <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Attitude Trim &amp; Orbital Calibration
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Fine-tune 3-axis reaction wheel attitude offsets alongside orbital velocity and thermal targets.
              </p>
            </div>
            <div className="flex items-center gap-gutter-sm">
              <button
                type="button"
                onClick={onResetMissionDefaults}
                className="px-gutter-md py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer whitespace-nowrap"
              >
                Restore Defaults
              </button>
              <button
                type="button"
                onClick={onCommit}
                className="px-gutter-md py-gutter-xs rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:opacity-90 transition-opacity duration-state-change cursor-pointer whitespace-nowrap"
              >
                Save Snapshot
              </button>
            </div>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-xl">
            <div className="flex flex-col gap-gutter-lg">
              <h3 className="font-label text-label-md text-light-primary dark:text-dark-primary">
                Orbital &amp; Downlink Envelope
              </h3>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Orbital Inclination</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-primary dark:text-dark-primary">
                    {cur.inclination.toFixed(1)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={0.5}
                  value={cur.inclination}
                  onChange={(e) => onUpdateParam('inclination', parseFloat(e.target.value))}
                  className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Orbital Velocity</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-primary dark:text-dark-primary">
                    {cur.velocity.toFixed(2)} km/s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.0}
                  step={0.1}
                  value={cur.velocity}
                  onChange={(e) => onUpdateParam('velocity', parseFloat(e.target.value))}
                  className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Cryo Bus Target</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-secondary dark:text-dark-secondary">
                    {cur.cryo.toFixed(1)} K
                  </span>
                </div>
                <input
                  type="range"
                  min={1.8}
                  max={6.0}
                  step={0.1}
                  value={cur.cryo}
                  onChange={(e) => onUpdateParam('cryo', parseFloat(e.target.value))}
                  className="w-full accent-light-secondary dark:accent-dark-secondary cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Antenna Gain</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-primary dark:text-dark-primary">
                    {cur.gain.toFixed(1)} dBi
                  </span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={48}
                  step={0.2}
                  value={cur.gain}
                  onChange={(e) => onUpdateParam('gain', parseFloat(e.target.value))}
                  className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
              </label>
            </div>

            <div className="flex flex-col gap-gutter-lg">
              <h3 className="font-label text-label-md text-light-secondary dark:text-dark-secondary">
                Spacecraft Attitude Trim
              </h3>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Yaw Offset</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-on-surface dark:text-dark-on-surface">
                    {cur.yawTrim.toFixed(1)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.2}
                  value={cur.yawTrim}
                  onChange={(e) => onUpdateParam('yawTrim', parseFloat(e.target.value))}
                  className="w-full accent-light-secondary dark:accent-dark-secondary cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Pitch Offset</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-on-surface dark:text-dark-on-surface">
                    {cur.pitchTrim.toFixed(1)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.2}
                  value={cur.pitchTrim}
                  onChange={(e) => onUpdateParam('pitchTrim', parseFloat(e.target.value))}
                  className="w-full accent-light-secondary dark:accent-dark-secondary cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md">Roll Offset</span>
                  <span className="font-mono text-mono-md tabular-nums text-light-on-surface dark:text-dark-on-surface">
                    {cur.rollTrim.toFixed(1)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.2}
                  value={cur.rollTrim}
                  onChange={(e) => onUpdateParam('rollTrim', parseFloat(e.target.value))}
                  className="w-full accent-light-secondary dark:accent-dark-secondary cursor-pointer"
                />
              </label>

              <div className="p-gutter-md rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Baseline Delta vs. Mission Spec
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  ΔINC {(cur.inclination - def.inclination >= 0 ? '+' : '')}
                  {(cur.inclination - def.inclination).toFixed(1)}° · ΔVEL{' '}
                  {cur.velocity - def.velocity >= 0 ? '+' : ''}
                  {(cur.velocity - def.velocity).toFixed(1)} km/s · ΔGAIN{' '}
                  {cur.gain - def.gain >= 0 ? '+' : ''}
                  {(cur.gain - def.gain).toFixed(1)} dBi
                </span>
              </div>
            </div>
          </div>

          {/* Orbital Maneuver Delta-V & Propellant Estimator */}
          {(() => {
            const deltaIncRad = (Math.abs(cur.inclination - def.inclination) * Math.PI) / 180;
            const planeChangeDvMs = 2 * cur.velocity * 1000 * Math.sin(deltaIncRad / 2);
            const velChangeDvMs = Math.abs(cur.velocity - def.velocity) * 1000;
            const totalDvMs = Math.sqrt(planeChangeDvMs * planeChangeDvMs + velChangeDvMs * velChangeDvMs);
            // Tsiolkovsky propellant estimate (m_dry = 1400 kg, Isp = 310 s)
            const ve = 310 * 9.80665;
            const propKg = 1400 * (Math.exp(totalDvMs / ve) - 1);
            const burnMinutes = totalDvMs / 18.5;

            return (
              <div className="pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
                <div className="p-gutter-md rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                    Required Maneuver Δv
                  </span>
                  <span className="font-headline text-title-lg text-light-primary dark:text-dark-primary tabular-nums">
                    {totalDvMs.toFixed(1)} m/s
                  </span>
                </div>
                <div className="p-gutter-md rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                    Est. Propellant Burn
                  </span>
                  <span className="font-headline text-title-lg text-light-secondary dark:text-dark-secondary tabular-nums">
                    {propKg.toFixed(1)} kg
                  </span>
                </div>
                <div className="p-gutter-md rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                    Thruster Burn Duration
                  </span>
                  <span className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {burnMinutes.toFixed(1)} min
                  </span>
                </div>
              </div>
            );
          })()}
        </article>

        {/* Fleet Parameter Matrix */}
        <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md">
          <header className="pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
            <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
              Fleet Comparison
            </h2>
          </header>

          <div className="flex flex-col gap-gutter-sm">
            {MISSION_ORDER.map((id) => {
              const mp = paramsByMission[id];
              const meta = MISSION_META[id];
              const selected = id === activeMission;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectMission(id)}
                  className={`p-gutter-md rounded border text-left transition-colors duration-state-change cursor-pointer ${
                    selected
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-primary dark:border-dark-primary'
                      : 'bg-light-surface-container/60 dark:bg-dark-surface-container/50 border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high'
                  }`}
                >
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                      {id}
                    </span>
                    <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary">
                      {meta.tagCode}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    {mp.orbit} · {mp.alt}
                  </p>
                  <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums mt-2">
                    INC {mp.inclination.toFixed(1)}° · {mp.cryo.toFixed(1)} K · {mp.gain.toFixed(1)} dBi
                  </p>
                </button>
              );
            })}
          </div>
        </article>
      </div>
    </div>
  );
}

interface LiveTelemetryExpandedViewProps {
  activeMission: MissionId;
  params: MissionParams;
  liveTick: number;
  isPaused: boolean;
  solarFlareActive?: boolean;
  telemetryHistory: TelemetrySample[];
  onTogglePause: () => void;
}

export function LiveTelemetryExpandedView({
  activeMission,
  params,
  liveTick,
  isPaused,
  solarFlareActive = false,
  telemetryHistory,
  onTogglePause,
}: LiveTelemetryExpandedViewProps) {
  const meta = MISSION_META[activeMission];
  const effectiveGain = solarFlareActive ? params.gain - 6.4 : params.gain;
  const linkMargin = (effectiveGain - 33.4).toFixed(2);
  const bitRateMbps = Math.max(0.8, 12.4 + (effectiveGain - 36) * 2.15).toFixed(1);

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-lg">
          <div>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
              Active Ground Receiver
            </span>
            <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface">
              {meta.groundStation}
            </span>
          </div>
          <div>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
              Link Margin
            </span>
            <span
              className={`font-mono text-mono-md tabular-nums ${
                solarFlareActive
                  ? 'text-light-error dark:text-dark-error'
                  : 'text-light-primary dark:text-dark-primary'
              }`}
            >
              {Number(linkMargin) >= 0 ? '+' : ''}
              {linkMargin} dB
            </span>
          </div>
          <div>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
              Downlink Throughput
            </span>
            <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {bitRateMbps} Mbps
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => {
              const header = 'tick,label,snr_db,ber_1e-6,anomaly\n';
              const rows = telemetryHistory
                .map((s) => `${s.tick},${s.label},${s.snr},${s.berMicro},${s.isAnomaly}`)
                .join('\n');
              const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `kamx-telemetry-${activeMission.toLowerCase()}.csv`;
              link.click();
              URL.revokeObjectURL(url);
            }}
            className="px-gutter-md py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer whitespace-nowrap"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            className="px-gutter-md py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer whitespace-nowrap"
          >
            {isPaused ? 'Resume Oscilloscope' : 'Freeze Oscilloscope'}
          </button>
        </div>
      </div>

      <TelemetryCards
        activeMission={activeMission}
        params={params}
        liveTick={liveTick}
        solarFlareActive={solarFlareActive}
      />
      <SnrBerTrendChart samples={telemetryHistory} solarFlareActive={solarFlareActive} />
      <TelemetryWaveform
        params={params}
        heightClass="h-72"
        isPaused={isPaused}
        solarFlareActive={solarFlareActive}
      />
    </div>
  );
}

interface SyncLogViewProps {
  entries: SyncLogEntry[];
  onRestoreSnapshot: (mission: MissionId, snapshot: MissionParams) => void;
  onClearLog: () => void;
}

export function SyncLogView({ entries, onRestoreSnapshot, onClearLog }: SyncLogViewProps) {
  return (
    <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div>
          <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Parameter Commit &amp; Sync Log
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Persisted mission parameter snapshots saved across sessions. Restore any previous configuration instantly.
          </p>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => {
              const blob = new Blob([JSON.stringify(entries, null, 2)], {
                type: 'application/json;charset=utf-8;',
              });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'kamx-sync-log.json';
              link.click();
              URL.revokeObjectURL(url);
            }}
            disabled={entries.length === 0}
            className="px-gutter-md py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-45 transition-colors duration-state-change cursor-pointer whitespace-nowrap"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={onClearLog}
            className="px-gutter-md py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer whitespace-nowrap"
          >
            Clear History
          </button>
        </div>
      </header>

      {entries.length === 0 ? (
        <div className="p-gutter-xl rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-center">
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No parameter commits recorded yet. Adjust sliders and click Commit Parameters to record a snapshot.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-md">
                <th className="py-gutter-sm pr-gutter-md">Timestamp</th>
                <th className="py-gutter-sm pr-gutter-md">Spacecraft</th>
                <th className="py-gutter-sm pr-gutter-md">Committed Parameters</th>
                <th className="py-gutter-sm pr-gutter-md">Operation</th>
                <th className="py-gutter-sm text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
              {entries.map((entry) => (
                <tr key={entry.id} className="text-body-sm">
                  <td className="py-gutter-md pr-gutter-md font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                    {entry.timestamp}
                  </td>
                  <td className="py-gutter-md pr-gutter-md font-label text-label-md text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                    {entry.mission}
                  </td>
                  <td className="py-gutter-md pr-gutter-md font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
                    {entry.summary}
                  </td>
                  <td className="py-gutter-md pr-gutter-md font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                    {entry.endpoint}
                  </td>
                  <td className="py-gutter-md text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onRestoreSnapshot(entry.mission, entry.snapshot)}
                      className="px-gutter-md py-gutter-xs rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer"
                    >
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
