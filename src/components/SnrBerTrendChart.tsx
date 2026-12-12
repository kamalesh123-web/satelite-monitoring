import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TelemetrySample } from '../types/mission';

interface SnrBerTrendChartProps {
  samples: TelemetrySample[];
  solarFlareActive?: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    dataKey?: string;
    payload?: TelemetrySample;
  }>;
  label?: string;
}

function TelemetryTrendTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const sample = payload[0]?.payload;
  if (!sample) return null;

  return (
    <div className="rounded bg-[#0B0F0E] border border-dark-outline-variant px-3 py-2 text-dark-on-surface shadow-sm">
      <div className="flex items-center justify-between gap-4 border-b border-dark-outline-variant/60 pb-1 mb-1">
        <span className="font-mono text-mono-sm text-dark-on-surface-variant">{label}</span>
        {sample.isAnomaly && (
          <span className="font-label text-label-sm text-dark-error">▲ Flare Anomaly</span>
        )}
      </div>
      <div className="flex flex-col gap-0.5 font-mono text-mono-sm tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-dark-primary">Downlink SNR</span>
          <span className="text-white">{sample.snr.toFixed(2)} dB</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-dark-secondary">BER Distribution</span>
          <span className="text-white">{sample.berMicro.toFixed(2)} × 10⁻⁶</span>
        </div>
      </div>
    </div>
  );
}

export function SnrBerTrendChart({ samples, solarFlareActive = false }: SnrBerTrendChartProps) {
  const count = samples.length || 1;
  const meanSnr = samples.reduce((acc, s) => acc + s.snr, 0) / count;
  const varianceSnr =
    samples.reduce((acc, s) => acc + Math.pow(s.snr - meanSnr, 2), 0) / count;
  const stdSnr = Math.sqrt(varianceSnr);
  const meanBer = samples.reduce((acc, s) => acc + s.berMicro, 0) / count;
  const peakBer = samples.reduce((max, s) => Math.max(max, s.berMicro), 0);

  return (
    <section
      aria-label="Downlink SNR and BER statistical trend"
      className={`rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border p-gutter-lg flex flex-col gap-gutter-md transition-colors duration-state-change ${
        solarFlareActive
          ? 'border-warning dark:border-dark-secondary'
          : 'border-light-outline-variant dark:border-dark-outline-variant'
      }`}
    >
      {/* Header & Statistical Summary Strip */}
      <div className="flex flex-wrap items-start justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Downlink SNR &amp; BER Statistical Distribution (Last 50 Ticks)
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Rolling 50-sample link quality envelope comparing carrier SNR (dB) against bit error rate (×10⁻⁶).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-lg font-mono text-mono-sm tabular-nums">
          <div className="flex flex-col">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Mean SNR (±σ)
            </span>
            <span className="text-light-primary dark:text-dark-primary font-semibold">
              {meanSnr.toFixed(2)} dB (±{stdSnr.toFixed(2)})
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Mean BER
            </span>
            <span className="text-light-secondary dark:text-dark-secondary font-semibold">
              {meanBer.toFixed(2)} × 10⁻⁶
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Peak BER
            </span>
            <span className="text-light-on-surface dark:text-dark-on-surface font-semibold">
              {peakBer.toFixed(2)} × 10⁻⁶
            </span>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-gutter-lg font-mono text-mono-sm">
        <span className="inline-flex items-center gap-1.5 text-light-primary dark:text-dark-primary">
          <span className="w-3 h-0.5 bg-light-primary dark:bg-dark-primary inline-block" />
          <span>CH1: Downlink SNR (dB)</span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-light-secondary dark:text-dark-secondary">
          <span className="w-2.5 h-2.5 rounded-xs bg-light-secondary/75 dark:bg-dark-secondary/75 inline-block" />
          <span>CH2: Bit Error Rate (×10⁻⁶)</span>
        </span>
      </div>

      {/* Recharts ComposedChart */}
      <div className="w-full h-64 bg-light-surface-container-lowest dark:bg-[#0B0F0E] rounded border border-light-outline-variant dark:border-dark-outline-variant p-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={samples} margin={{ top: 10, right: 14, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="snrAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#80D5CB" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#80D5CB" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(136, 147, 145, 0.22)" />
            <XAxis
              dataKey="label"
              tick={{ fill: '#889391', fontSize: 11, fontFamily: 'Space Mono, monospace' }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(136, 147, 145, 0.35)' }}
              interval={9}
            />
            <YAxis
              yAxisId="snr"
              domain={['dataMin - 2', 'dataMax + 2']}
              tick={{ fill: '#80D5CB', fontSize: 11, fontFamily: 'Space Mono, monospace' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => `${v.toFixed(0)}`}
              width={36}
            />
            <YAxis
              yAxisId="ber"
              orientation="right"
              domain={[0, 'auto']}
              tick={{ fill: '#FFB68E', fontSize: 11, fontFamily: 'Space Mono, monospace' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => `${v.toFixed(0)}e-6`}
              width={46}
            />
            <Tooltip content={<TelemetryTrendTooltip />} />
            <ReferenceLine
              yAxisId="snr"
              y={meanSnr}
              stroke="#80D5CB"
              strokeDasharray="4 4"
              strokeOpacity={0.5}
            />
            <Bar
              yAxisId="ber"
              dataKey="berMicro"
              name="BER (×10⁻⁶)"
              fill="#FFB68E"
              fillOpacity={0.55}
              radius={[2, 2, 0, 0]}
              barSize={7}
              isAnimationActive={false}
            />
            <Area
              yAxisId="snr"
              type="monotone"
              dataKey="snr"
              name="Downlink SNR (dB)"
              stroke="#80D5CB"
              strokeWidth={2}
              fill="url(#snrAreaFill)"
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
