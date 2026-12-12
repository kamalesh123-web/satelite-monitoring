import { useEffect, useRef, useState } from 'react';
import type { MissionParams } from '../types/mission';

interface TelemetryWaveformProps {
  params: MissionParams;
  heightClass?: string;
  isPaused?: boolean;
  solarFlareActive?: boolean;
}

export function TelemetryWaveform({
  params,
  heightClass = 'h-36',
  isPaused = false,
  solarFlareActive = false,
}: TelemetryWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paramsRef = useRef<MissionParams>(params);
  const pausedRef = useRef(isPaused);
  const flareRef = useRef(solarFlareActive);
  const hoverRatioRef = useRef<number | null>(null);
  const phaseRef = useRef(0);

  const [probeReadout, setProbeReadout] = useState<{
    xPercent: number;
    snr: string;
    drift: string;
  } | null>(null);

  useEffect(() => {
    paramsRef.current = params;
  }, [params]);

  useEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    flareRef.current = solarFlareActive;
  }, [solarFlareActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(300, Math.floor(rect.width * dpr));
      canvas.height = Math.max(100, Math.floor(rect.height * dpr));
    };

    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
    resize();

    let rafId = 0;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const dpr = window.devicePixelRatio || 1;
      const cur = paramsRef.current;
      const phase = phaseRef.current;
      const isFlare = flareRef.current;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = isFlare ? '#160D0D' : '#0B0F0E';
      ctx.fillRect(0, 0, w, h);

      // Subtle horizontal & vertical oscilloscope grid
      ctx.strokeStyle = isFlare ? 'rgba(180, 83, 9, 0.32)' : 'rgba(62, 73, 71, 0.35)';
      ctx.lineWidth = 1 * dpr;
      for (let y = h * 0.25; y < h; y += h * 0.25) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let x = w * 0.2; x < w; x += w * 0.2) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      const step = Math.max(3, Math.round(4 * dpr));

      // CH1: Downlink SNR (Teal, or distorted with RF burst noise & fade dips during Solar Flare)
      ctx.strokeStyle = isFlare ? '#FFB4AB' : '#80D5CB';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      for (let x = 0; x <= w; x += step) {
        const u = x / w;
        const t = u * 14 + phase;
        const amp = (cur.gain - 30) * 1.35 * dpr;
        let y = h * 0.4 + Math.sin(t) * amp * 0.55 + Math.cos(t * 2.3) * 5.5 * dpr;
        if (isFlare) {
          const burst =
            Math.sin(u * 68 + phase * 7.5) * 11 * dpr +
            Math.cos(u * 137 - phase * 11.2) * 7 * dpr;
          const fadeDip = Math.max(0, Math.sin(u * 9 + phase * 1.9)) * 18 * dpr;
          y = Math.max(8 * dpr, Math.min(h - 8 * dpr, y + burst + fadeDip));
        }
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // CH2: Cryo Thermal Drift (Solar Ochre, with transient thermal spike anomalies during Solar Flare)
      ctx.strokeStyle = '#FFB68E';
      ctx.lineWidth = (isFlare ? 2.2 : 1.8) * dpr;
      ctx.beginPath();
      for (let x = 0; x <= w; x += step) {
        const u = x / w;
        const t = u * 10 - phase * 0.7;
        let y = h * 0.68 + Math.sin(t * 1.4) * (cur.cryo * 3.4 * dpr);
        if (isFlare) {
          const spike =
            Math.sin(u * 52 - phase * 6.4) * 9 * dpr -
            Math.pow(Math.abs(Math.sin(u * 7.5 + phase * 1.3)), 6) * 24 * dpr;
          y = Math.max(8 * dpr, Math.min(h - 8 * dpr, y + spike));
        }
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Crosshair probe line
      if (hoverRatioRef.current !== null) {
        const hx = hoverRatioRef.current * w;
        ctx.strokeStyle = 'rgba(224, 227, 225, 0.45)';
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, h);
        ctx.stroke();
      }

      if (!pausedRef.current && !reducedMotion) {
        phaseRef.current += isFlare ? 0.055 : 0.03;
      }
      rafId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    hoverRatioRef.current = ratio;
    const phase = phaseRef.current;
    const t1 = ratio * 14 + phase;
    const t2 = ratio * 10 - phase * 0.7;
    const flarePenalty = solarFlareActive
      ? -6.4 + Math.sin(ratio * 68 + phase * 7.5) * 3.2
      : 0;
    const flareDrift = solarFlareActive
      ? 24.5 + Math.sin(ratio * 52 - phase * 6.4) * 14.0
      : 0;
    const snrVal =
      params.gain + Math.sin(t1) * 0.42 + Math.cos(t1 * 2.3) * 0.14 + flarePenalty;
    const driftMk = Math.sin(t2 * 1.4) * params.cryo * 3.2 + flareDrift;
    setProbeReadout({
      xPercent: ratio * 100,
      snr: snrVal.toFixed(2),
      drift: (driftMk >= 0 ? '+' : '') + driftMk.toFixed(1),
    });
  };

  const handlePointerLeave = () => {
    hoverRatioRef.current = null;
    setProbeReadout(null);
  };

  return (
    <section
      aria-label="Telemetry waveform monitor"
      className={`rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border p-gutter-lg flex flex-col gap-gutter-md transition-colors duration-state-change ${
        solarFlareActive
          ? 'border-warning dark:border-dark-secondary'
          : 'border-light-outline-variant dark:border-dark-outline-variant'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-wrap items-center gap-gutter-md">
          <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Real-Time Spectral &amp; Thermal Telemetry
          </h2>
          {solarFlareActive && (
            <span className="inline-flex items-center gap-1 font-label text-label-md text-warning dark:text-dark-secondary">
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                warning
              </span>
              <span>Solar Flare Interference</span>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-gutter-lg">
          <span
            className={`font-mono text-mono-md ${
              solarFlareActive
                ? 'text-light-error dark:text-dark-error'
                : 'text-light-primary dark:text-dark-primary'
            }`}
          >
            CH1: Downlink SNR (dB)
          </span>
          <span className="font-mono text-mono-md text-light-secondary dark:text-dark-secondary">
            CH2: Cryo Drift (mK)
          </span>
        </div>
      </div>

      <div
        className={`relative w-full ${heightClass} bg-[#0B0F0E] rounded border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden`}
      >
        <canvas
          ref={canvasRef}
          onMouseMove={handlePointerMove}
          onMouseLeave={handlePointerLeave}
          className="w-full h-full block cursor-crosshair"
        />
        {probeReadout && (
          <div
            className="pointer-events-none absolute top-2 px-2 py-1 rounded bg-[#101414]/90 border border-dark-outline-variant font-mono text-mono-sm text-dark-on-surface tabular-nums whitespace-nowrap"
            style={{
              left: `${Math.min(76, Math.max(2, probeReadout.xPercent))}%`,
            }}
          >
            SNR {probeReadout.snr} dB · Drift {probeReadout.drift} mK
          </div>
        )}
      </div>
    </section>
  );
}
