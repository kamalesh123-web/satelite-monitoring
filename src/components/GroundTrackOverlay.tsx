import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { MISSION_META, MISSION_ORDER } from '../data/missions';
import type { MissionId, MissionParamMap } from '../types/mission';

interface GroundTrackOverlayProps {
  activeMission: MissionId;
  paramsByMission: MissionParamMap;
  orbitAnglesRef: React.MutableRefObject<Record<MissionId, number>>;
  solarFlareActive?: boolean;
}

// Simplified equirectangular continent polygons [lon, lat]
const CONTINENT_POLYGONS: Array<Array<[number, number]>> = [
  // North & Central America
  [
    [-168, 66], [-162, 70], [-140, 70], [-125, 72], [-100, 74], [-82, 70],
    [-64, 62], [-54, 52], [-66, 44], [-76, 35], [-81, 25], [-84, 30],
    [-90, 29], [-97, 26], [-96, 19], [-88, 21], [-83, 10], [-78, 8],
    [-85, 11], [-94, 15], [-105, 20], [-112, 28], [-117, 32], [-124, 42],
    [-125, 49], [-136, 58], [-152, 60], [-166, 60],
  ],
  // Greenland
  [
    [-54, 60], [-44, 60], [-32, 68], [-18, 76], [-24, 82], [-50, 82],
    [-68, 77], [-58, 70],
  ],
  // South America
  [
    [-78, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
    [-40, -22], [-48, -28], [-54, -34], [-64, -41], [-68, -54], [-74, -52],
    [-74, -40], [-71, -30], [-70, -18], [-77, -12], [-81, -4], [-79, 2],
  ],
  // Europe & Scandinavia
  [
    [-9, 37], [-9, 43], [-2, 43], [-5, 48], [2, 51], [8, 54], [10, 58],
    [5, 61], [15, 69], [28, 71], [32, 68], [28, 60], [20, 55], [14, 54],
    [18, 45], [14, 40], [18, 40], [23, 37], [28, 41], [32, 46], [40, 44],
    [28, 36], [16, 38], [10, 44], [3, 43], [-5, 36],
  ],
  // Africa
  [
    [-17, 15], [-13, 28], [-6, 36], [10, 37], [12, 33], [25, 32], [33, 31],
    [38, 22], [43, 12], [51, 12], [46, 2], [40, -10], [35, -24], [28, -33],
    [18, -35], [14, -22], [12, -12], [9, 4], [2, 6], [-8, 4], [-15, 11],
  ],
  // Asia & Middle East
  [
    [28, 41], [36, 37], [35, 31], [44, 13], [58, 22], [56, 26], [62, 25],
    [68, 23], [77, 8], [82, 16], [89, 22], [96, 16], [100, 13], [104, 2],
    [108, 12], [108, 21], [116, 23], [122, 31], [120, 38], [126, 35],
    [129, 38], [132, 43], [141, 52], [138, 57], [150, 60], [162, 60],
    [175, 66], [160, 70], [130, 73], [102, 76], [80, 73], [66, 70],
    [58, 68], [52, 55], [46, 46], [38, 45],
  ],
  // Japan & Maritime SE Asia
  [
    [131, 32], [136, 34], [141, 38], [145, 44], [140, 42], [136, 37],
  ],
  [
    [96, 5], [104, -1], [106, -7], [114, -8], [118, -3], [116, 4], [104, 1],
  ],
  // Australia
  [
    [114, -22], [122, -17], [131, -12], [136, -12], [142, -11], [146, -18],
    [153, -26], [150, -37], [140, -38], [132, -32], [122, -34], [115, -34],
  ],
  // Antarctica
  [
    [-180, -72], [-120, -74], [-60, -65], [-30, -73], [20, -70], [80, -68],
    [140, -67], [180, -72], [180, -90], [-180, -90],
  ],
];

const DSN_STATIONS = [
  { code: 'GDS', station: 'Ka-Band Goldstone', lon: -116.89, lat: 35.43 },
  { code: 'MDS', station: 'Ka-Band Madrid', lon: -4.25, lat: 40.43 },
  { code: 'CDS', station: 'Ka-Band Canberra', lon: 148.98, lat: -35.4 },
];

function lonLatToXY(lon: number, lat: number, w: number, h: number): [number, number] {
  const x = ((lon + 180) / 360) * w;
  const y = ((90 - lat) / 180) * h;
  return [x, y];
}

function projectGroundPoint(
  theta: number,
  inclinationDeg: number,
  earthSpinOffset: number
): { lon: number; lat: number } {
  const incRad = (inclinationDeg * Math.PI) / 180;
  const sinLat = Math.max(-1, Math.min(1, Math.sin(incRad) * Math.sin(theta)));
  const lat = (Math.asin(sinLat) * 180) / Math.PI;
  const lonInertial = (Math.atan2(Math.cos(incRad) * Math.sin(theta), Math.cos(theta)) * 180) / Math.PI;
  let lon = (lonInertial - earthSpinOffset) % 360;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return { lon, lat };
}

function formatLatLon(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${ns} · ${Math.abs(lon).toFixed(1)}°${ew}`;
}

export function GroundTrackOverlay({
  activeMission,
  paramsByMission,
  orbitAnglesRef,
  solarFlareActive = false,
}: GroundTrackOverlayProps) {
  const [expanded, setExpanded] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coordsTextRef = useRef<HTMLSpanElement | null>(null);

  const activeMissionRef = useRef(activeMission);
  const paramsRef = useRef(paramsByMission);
  const flareRef = useRef(solarFlareActive);

  useEffect(() => {
    activeMissionRef.current = activeMission;
  }, [activeMission]);

  useEffect(() => {
    paramsRef.current = paramsByMission;
  }, [paramsByMission]);

  useEffect(() => {
    flareRef.current = solarFlareActive;
  }, [solarFlareActive]);

  useEffect(() => {
    if (!expanded) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(220, Math.floor(parent.clientWidth));
      const h = Math.max(110, Math.floor(parent.clientHeight));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    };

    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
    resize();

    let rafId = 0;

    const drawTrackSegment = (
      startOffset: number,
      endOffset: number,
      steps: number,
      curTheta: number,
      inclination: number,
      baseEarthDeg: number,
      w: number,
      h: number
    ) => {
      let prevLon: number | null = null;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const dTheta = startOffset + ((endOffset - startOffset) * s) / steps;
        const theta = curTheta + dTheta;
        // Earth rotates slowly under the orbit
        const earthSpin = baseEarthDeg + theta * 14.5;
        const { lon, lat } = projectGroundPoint(theta, inclination, earthSpin);
        const [x, y] = lonLatToXY(lon, lat, w, h);

        if (prevLon === null || Math.abs(lon - prevLon) > 180) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        prevLon = lon;
      }
      ctx.stroke();
    };

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const curActive = activeMissionRef.current;
      const allParams = paramsRef.current;
      const isFlare = flareRef.current;

      ctx.clearRect(0, 0, w, h);

      // Deep ocean backdrop
      ctx.fillStyle = isFlare ? '#120C0C' : '#080C0C';
      ctx.fillRect(0, 0, w, h);

      // Graticule (every 60 deg lon, 30 deg lat)
      ctx.strokeStyle = 'rgba(62, 73, 71, 0.28)';
      ctx.lineWidth = 0.8 * dpr;
      for (let lon = -120; lon <= 120; lon += 60) {
        const [gx] = lonLatToXY(lon, 0, w, h);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let lat = -60; lat <= 60; lat += 30) {
        const [, gy] = lonLatToXY(0, lat, w, h);
        ctx.beginPath();
        if (lat === 0) ctx.setLineDash([3 * dpr, 3 * dpr]);
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
        if (lat === 0) ctx.setLineDash([]);
      }

      // Earth landmass silhouettes
      ctx.fillStyle = '#142221';
      ctx.strokeStyle = '#2B423F';
      ctx.lineWidth = 0.9 * dpr;
      for (const poly of CONTINENT_POLYGONS) {
        ctx.beginPath();
        poly.forEach(([lon, lat], idx) => {
          const [px, py] = lonLatToXY(lon, lat, w, h);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // DSN Ground Stations
      const activeStation = MISSION_META[curActive].groundStation;
      for (const st of DSN_STATIONS) {
        const [sx, sy] = lonLatToXY(st.lon, st.lat, w, h);
        const isServing = st.station === activeStation;
        if (isServing) {
          ctx.strokeStyle = isFlare ? 'rgba(255, 180, 171, 0.45)' : 'rgba(128, 213, 203, 0.38)';
          ctx.lineWidth = 1 * dpr;
          ctx.beginPath();
          ctx.arc(sx, sy, 9 * dpr, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = isServing ? (isFlare ? '#FFB4AB' : '#80D5CB') : 'rgba(189, 201, 198, 0.5)';
        ctx.beginPath();
        ctx.arc(sx, sy, (isServing ? 2.4 : 1.7) * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw orbit ground tracks (inactive first, active on top)
      const ordered = [...MISSION_ORDER].sort((a, b) =>
        a === curActive ? 1 : b === curActive ? -1 : 0
      );

      for (const id of ordered) {
        const meta = MISSION_META[id];
        const mp = allParams[id];
        const isSelected = id === curActive;
        const thetaNow = orbitAnglesRef.current[id] ?? 0;
        const baseEarthDeg = id === 'Kepler-Array' ? 35 : id === 'Helios-4' ? -60 : 120;

        // Past orbital ground track (solid)
        ctx.strokeStyle = isSelected ? meta.accentHex : 'rgba(189, 201, 198, 0.22)';
        ctx.lineWidth = (isSelected ? 1.7 : 0.9) * dpr;
        ctx.setLineDash([]);
        drawTrackSegment(
          -Math.PI * 2.2,
          0,
          96,
          thetaNow,
          mp.inclination,
          baseEarthDeg,
          w,
          h
        );

        // Forward predicted ground track (dashed for selected mission)
        if (isSelected) {
          ctx.strokeStyle = isFlare ? 'rgba(255, 182, 142, 0.75)' : 'rgba(163, 250, 239, 0.55)';
          ctx.lineWidth = 1.2 * dpr;
          ctx.setLineDash([4 * dpr, 3 * dpr]);
          drawTrackSegment(
            0,
            Math.PI * 1.6,
            64,
            thetaNow,
            mp.inclination,
            baseEarthDeg,
            w,
            h
          );
          ctx.setLineDash([]);
        }

        // Current sub-satellite point
        const { lon, lat } = projectGroundPoint(
          thetaNow,
          mp.inclination,
          baseEarthDeg + thetaNow * 14.5
        );
        const [mx, my] = lonLatToXY(lon, lat, w, h);

        if (isSelected) {
          ctx.strokeStyle = isFlare ? '#FFB4AB' : '#FFFFFF';
          ctx.lineWidth = 1.3 * dpr;
          ctx.beginPath();
          ctx.arc(mx, my, 5.5 * dpr, 0, Math.PI * 2);
          ctx.stroke();

          if (coordsTextRef.current) {
            coordsTextRef.current.textContent = formatLatLon(lat, lon);
          }
        }

        ctx.fillStyle = meta.accentHex;
        ctx.beginPath();
        ctx.arc(mx, my, (isSelected ? 3 : 2) * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [expanded, orbitAnglesRef]);

  return (
    <div
      className="pointer-events-auto absolute bottom-3 left-3 z-10 rounded bg-[#0B0F0E]/92 border border-dark-outline-variant text-dark-on-surface overflow-hidden"
      style={{ width: expanded ? '268px' : 'auto' }}
    >
      {/* Overlay Header Strip */}
      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-b border-dark-outline-variant/70">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="material-symbols-outlined text-body-md text-dark-primary shrink-0" aria-hidden="true">
            public
          </span>
          <span className="font-label text-label-sm text-dark-on-surface whitespace-nowrap">
            2D Ground Track
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {expanded && (
            <span
              ref={coordsTextRef}
              className="font-mono text-mono-sm text-dark-primary tabular-nums whitespace-nowrap"
            >
              0.0°N · 0.0°E
            </span>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse 2D ground track map' : 'Expand 2D ground track map'}
            className="px-1.5 py-0.5 rounded bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface border border-dark-outline-variant font-mono text-mono-sm transition-colors duration-state-change cursor-pointer whitespace-nowrap"
          >
            {expanded ? 'Hide' : 'Show'}
          </button>
        </div>
      </div>

      {/* Equirectangular Earth Orbit Projection Canvas */}
      {expanded && (
        <div className="relative w-full h-32">
          <canvas ref={canvasRef} className="w-full h-full block" />
          <div className="pointer-events-none absolute bottom-1 right-1.5 font-mono text-[10px] leading-none text-dark-on-surface-variant/85">
            {activeMission} · DSN {MISSION_META[activeMission].groundStation.replace('Ka-Band ', '')}
          </div>
        </div>
      )}
    </div>
  );
}
