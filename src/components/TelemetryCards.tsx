import { MISSION_META } from '../data/missions';
import type { MissionId, MissionParams } from '../types/mission';

interface TelemetryCardsProps {
  activeMission: MissionId;
  params: MissionParams;
  liveTick: number;
  solarFlareActive?: boolean;
}

export function TelemetryCards({
  activeMission,
  params,
  liveTick,
  solarFlareActive = false,
}: TelemetryCardsProps) {
  const meta = MISSION_META[activeMission];
  const fluxJitter = Math.round(Math.sin(liveTick * 0.4) * (meta.solarFluxBase > 100 ? 2 : 1));
  const flareFluxSurge = solarFlareActive ? Math.round(310 + Math.sin(liveTick * 1.9) * 45) : 0;
  const solarFlux = (meta.solarFluxBase + fluxJitter + flareFluxSurge).toLocaleString();

  const cryoVal = params.cryo + (solarFlareActive ? 0.7 + Math.abs(Math.sin(liveTick * 1.4)) * 0.4 : 0);
  const snrVal = params.gain - (solarFlareActive ? 6.4 + Math.abs(Math.cos(liveTick * 1.7)) * 1.8 : 0);

  const reactionRpm = Math.round(
    meta.baseRpm +
      (params.velocity - 1.4) * 180 +
      Math.cos(liveTick * 0.6) * 8 +
      (solarFlareActive ? Math.sin(liveTick * 2.3) * 145 : 0)
  ).toLocaleString();

  const cryoStatus = solarFlareActive
    ? '▲ Thermal spike (+0.8 K)'
    : params.cryo > 5.0
      ? 'Thermal margin narrow'
      : 'Helium loop nominal';

  return (
    <section
      aria-label="Real-time telemetry readouts"
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg items-stretch"
    >
      <article
        className={`h-full flex flex-col justify-between gap-gutter-sm p-gutter-lg rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border transition-colors duration-state-change ${
          solarFlareActive
            ? 'border-warning dark:border-dark-secondary'
            : 'border-light-outline-variant dark:border-dark-outline-variant'
        }`}
      >
        <header className="flex items-center justify-between gap-gutter-sm">
          <h3 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Solar Flux
          </h3>
          <span
            className="material-symbols-outlined text-title-lg text-light-secondary dark:text-dark-secondary"
            aria-hidden="true"
          >
            wb_sunny
          </span>
        </header>
        <div>
          <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {solarFlux} W/m²
          </p>
          <p
            className={`font-body text-body-sm ${
              solarFlareActive
                ? 'text-warning dark:text-dark-secondary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            {solarFlareActive ? '▲ Solar flare irradiance surge' : `Array efficiency ${meta.arrayEfficiency.toFixed(1)}%`}
          </p>
        </div>
      </article>

      <article
        className={`h-full flex flex-col justify-between gap-gutter-sm p-gutter-lg rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border transition-colors duration-state-change ${
          solarFlareActive
            ? 'border-warning dark:border-dark-secondary'
            : 'border-light-outline-variant dark:border-dark-outline-variant'
        }`}
      >
        <header className="flex items-center justify-between gap-gutter-sm">
          <h3 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Cryo Bus Temp
          </h3>
          <span
            className="material-symbols-outlined text-title-lg text-light-primary dark:text-dark-primary"
            aria-hidden="true"
          >
            ac_unit
          </span>
        </header>
        <div>
          <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {cryoVal.toFixed(1)} K
          </p>
          <p
            className={`font-body text-body-sm ${
              solarFlareActive
                ? 'text-warning dark:text-dark-secondary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            {cryoStatus}
          </p>
        </div>
      </article>

      <article
        className={`h-full flex flex-col justify-between gap-gutter-sm p-gutter-lg rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border transition-colors duration-state-change ${
          solarFlareActive
            ? 'border-light-error dark:border-dark-error'
            : 'border-light-outline-variant dark:border-dark-outline-variant'
        }`}
      >
        <header className="flex items-center justify-between gap-gutter-sm">
          <h3 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Downlink SNR
          </h3>
          <span
            className={`material-symbols-outlined text-title-lg ${
              solarFlareActive
                ? 'text-light-error dark:text-dark-error'
                : 'text-light-primary dark:text-dark-primary'
            }`}
            aria-hidden="true"
          >
            wifi_tethering
          </span>
        </header>
        <div>
          <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {snrVal.toFixed(1)} dB
          </p>
          <p
            className={`font-body text-body-sm ${
              solarFlareActive
                ? 'text-light-error dark:text-dark-error'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            {solarFlareActive ? '▲ Flare RF attenuation' : meta.groundStation}
          </p>
        </div>
      </article>

      <article
        className={`h-full flex flex-col justify-between gap-gutter-sm p-gutter-lg rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border transition-colors duration-state-change ${
          solarFlareActive
            ? 'border-warning dark:border-dark-secondary'
            : 'border-light-outline-variant dark:border-dark-outline-variant'
        }`}
      >
        <header className="flex items-center justify-between gap-gutter-sm">
          <h3 className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Reaction Wheel
          </h3>
          <span
            className="material-symbols-outlined text-title-lg text-light-secondary dark:text-dark-secondary"
            aria-hidden="true"
          >
            motion_mode
          </span>
        </header>
        <div>
          <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {reactionRpm} RPM
          </p>
          <p
            className={`font-body text-body-sm ${
              solarFlareActive
                ? 'text-warning dark:text-dark-secondary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            {solarFlareActive ? '▲ Attitude disturbance' : `Pointing jitter ${meta.pointingJitter}`}
          </p>
        </div>
      </article>
    </section>
  );
}
