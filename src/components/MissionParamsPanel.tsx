import type { MissionId, MissionParams } from '../types/mission';

interface MissionParamsPanelProps {
  activeMission: MissionId;
  params: MissionParams;
  syncStatus: string;
  onUpdateParam: (key: 'inclination' | 'velocity' | 'cryo' | 'gain', value: number) => void;
}

export function MissionParamsPanel({
  activeMission,
  params,
  syncStatus,
  onUpdateParam,
}: MissionParamsPanelProps) {
  return (
    <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col justify-between gap-gutter-lg">
      <div className="flex flex-col gap-gutter-lg">
        <header className="flex items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
          <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Mission Parameters
          </h2>
          <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary">
            {activeMission}
          </span>
        </header>

        {/* Slider 1: Orbital Inclination */}
        <label className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Orbital Inclination
            </span>
            <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
              {params.inclination.toFixed(1)}°
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={90}
            step={0.5}
            value={params.inclination}
            onChange={(e) => onUpdateParam('inclination', parseFloat(e.target.value))}
            className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
          />
        </label>

        {/* Slider 2: Orbital Velocity */}
        <label className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Orbital Velocity
            </span>
            <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
              {params.velocity.toFixed(2)} km/s
            </span>
          </div>
          <input
            type="range"
            min={0.4}
            max={3.0}
            step={0.1}
            value={params.velocity}
            onChange={(e) => onUpdateParam('velocity', parseFloat(e.target.value))}
            className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
          />
        </label>

        {/* Slider 3: Cryogenic Bus Target */}
        <label className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Cryo Bus Target
            </span>
            <span className="font-mono text-mono-md text-light-secondary dark:text-dark-secondary tabular-nums">
              {params.cryo.toFixed(1)} K
            </span>
          </div>
          <input
            type="range"
            min={1.8}
            max={6.0}
            step={0.1}
            value={params.cryo}
            onChange={(e) => onUpdateParam('cryo', parseFloat(e.target.value))}
            className="w-full accent-light-secondary dark:accent-dark-secondary cursor-pointer"
          />
        </label>

        {/* Slider 4: Antenna Gain */}
        <label className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Antenna Gain
            </span>
            <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
              {params.gain.toFixed(1)} dBi
            </span>
          </div>
          <input
            type="range"
            min={32}
            max={48}
            step={0.2}
            value={params.gain}
            onChange={(e) => onUpdateParam('gain', parseFloat(e.target.value))}
            className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
          />
        </label>
      </div>

      {/* Commit Feedback */}
      <div className="p-gutter-md rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
        <p className="font-mono text-mono-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
          {syncStatus}
        </p>
      </div>
    </article>
  );
}
