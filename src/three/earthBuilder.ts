import * as THREE from 'three';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type {
  Feature,
  FeatureCollection,
  GeoJsonObject,
  GeometryCollection as GeoJsonGeometryCollection,
  MultiPolygon,
  Polygon,
  Position,
} from 'geojson';
import land50m from 'world-atlas/land-50m.json';

export const EARTH_RADIUS = 1.56;
export const EARTH_AXIAL_TILT_RAD = THREE.MathUtils.degToRad(23.4);
export const EARTH_SUN_DIR = new THREE.Vector3(14, 5, 11).normalize();

export interface RealisticEarthAssembly {
  group: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudMesh: THREE.Mesh;
  atmosphereMesh: THREE.Mesh;
  update: (delta: number, elapsed: number, speedMult: number, isFlare: boolean) => void;
  dispose: () => void;
}

// Fast deterministic 3D gradient/value noise on unit sphere (zero seams at +-180 deg & poles)
function hash3(ix: number, iy: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3(x: number, y: number, z: number, octaves: number): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    value += amp * noise3(x * freq, y * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return value / norm;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function gauss2(lon: number, lat: number, cLon: number, cLat: number, sLon: number, sLat: number): number {
  const dLon = (lon - cLon) / sLon;
  const dLat = (lat - cLat) / sLat;
  return Math.exp(-(dLon * dLon + dLat * dLat));
}

function tracePolygonRings(
  ctx: CanvasRenderingContext2D,
  rings: Position[][],
  width: number,
  height: number
) {
  ctx.beginPath();
  for (const ring of rings) {
    if (ring.length === 0) continue;
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = ((lon + 180) / 360) * width;
      const y = ((90 - lat) / 180) * height;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
}

function drawLandMask(width: number, height: number): {
  landData: Uint8ClampedArray;
  shelfData: Uint8ClampedArray;
} {
  const topology = land50m as unknown as Topology<{ land: GeometryCollection }>;
  const geo = feature(topology, topology.objects.land) as unknown as GeoJsonObject;

  const landCanvas = document.createElement('canvas');
  landCanvas.width = width;
  landCanvas.height = height;
  const lCtx = landCanvas.getContext('2d')!;
  lCtx.fillStyle = '#000000';
  lCtx.fillRect(0, 0, width, height);
  lCtx.fillStyle = '#ffffff';

  const drawGeo = (obj: GeoJsonObject) => {
    if (obj.type === 'FeatureCollection') {
      const fc = obj as FeatureCollection;
      for (const f of fc.features) drawGeo(f);
    } else if (obj.type === 'Feature') {
      const feat = obj as Feature;
      if (feat.geometry) drawGeo(feat.geometry);
    } else if (obj.type === 'GeometryCollection') {
      const gc = obj as GeoJsonGeometryCollection;
      for (const g of gc.geometries) drawGeo(g);
    } else if (obj.type === 'Polygon') {
      tracePolygonRings(lCtx, (obj as Polygon).coordinates, width, height);
    } else if (obj.type === 'MultiPolygon') {
      for (const poly of (obj as MultiPolygon).coordinates) {
        tracePolygonRings(lCtx, poly, width, height);
      }
    }
  };
  drawGeo(geo);

  // Soft continental shelf blur mask using hardware/Skia 2D canvas blur
  const shelfCanvas = document.createElement('canvas');
  shelfCanvas.width = width;
  shelfCanvas.height = height;
  const sCtx = shelfCanvas.getContext('2d')!;
  sCtx.fillStyle = '#000000';
  sCtx.fillRect(0, 0, width, height);
  sCtx.filter = 'blur(12px)';
  sCtx.drawImage(landCanvas, 0, 0);
  sCtx.filter = 'blur(4px)';
  sCtx.globalAlpha = 0.65;
  sCtx.drawImage(landCanvas, 0, 0);
  sCtx.filter = 'none';
  sCtx.globalAlpha = 1;

  return {
    landData: lCtx.getImageData(0, 0, width, height).data,
    shelfData: sCtx.getImageData(0, 0, width, height).data,
  };
}

// Major real-world metropolitan clusters [lon, lat, radiusDeg, intensity]
const CITY_HUBS: Array<[number, number, number, number]> = [
  // North America
  [-74.0, 40.7, 3.8, 1.0], [-77.0, 38.9, 3.2, 0.9], [-87.6, 41.8, 3.5, 0.95],
  [-83.0, 42.3, 3.0, 0.85], [-79.4, 43.6, 2.8, 0.85], [-71.0, 42.3, 2.4, 0.85],
  [-80.2, 25.8, 2.4, 0.8], [-84.4, 33.7, 2.8, 0.8], [-95.3, 29.7, 3.2, 0.85],
  [-96.8, 32.8, 3.0, 0.85], [-118.2, 34.0, 3.6, 1.0], [-122.4, 37.7, 2.6, 0.85],
  [-122.3, 47.6, 2.2, 0.75], [-99.1, 19.4, 3.2, 0.95], [-103.3, 20.6, 2.2, 0.75],
  // South America
  [-46.6, -23.5, 3.4, 0.95], [-43.2, -22.9, 2.6, 0.85], [-58.4, -34.6, 3.0, 0.9],
  [-70.6, -33.4, 2.2, 0.75], [-74.1, 4.7, 2.4, 0.8], [-77.0, -12.0, 2.2, 0.75],
  [-66.9, 10.5, 2.2, 0.75],
  // Europe & Mediterranean
  [-0.1, 51.5, 3.4, 1.0], [2.3, 48.8, 3.6, 1.0], [4.9, 52.3, 3.0, 0.95],
  [10.0, 51.0, 4.2, 0.95], [12.5, 41.9, 3.0, 0.85], [9.2, 45.4, 3.2, 0.9],
  [-3.7, 40.4, 2.8, 0.85], [2.1, 41.4, 2.2, 0.8], [21.0, 52.2, 3.2, 0.8],
  [30.5, 50.4, 2.8, 0.75], [37.6, 55.7, 3.8, 0.95], [30.3, 59.9, 2.4, 0.75],
  [29.0, 41.0, 3.0, 0.9], [23.7, 38.0, 2.0, 0.75],
  // Middle East & Africa
  [31.2, 30.0, 2.8, 1.0], [31.5, 26.5, 2.2, 0.75], [35.2, 31.8, 2.4, 0.85],
  [44.4, 33.3, 2.5, 0.8], [51.4, 35.7, 3.0, 0.85], [46.7, 24.7, 2.8, 0.85],
  [55.3, 25.2, 2.8, 0.95], [3.4, 6.5, 2.8, 0.85], [-7.6, 33.6, 2.2, 0.75],
  [28.0, -26.2, 2.8, 0.85], [18.4, -33.9, 2.0, 0.7], [36.8, -1.3, 2.2, 0.7],
  // South Asia
  [77.2, 28.6, 4.2, 1.0], [72.8, 19.1, 3.4, 0.95], [88.3, 22.6, 3.6, 0.95],
  [77.6, 13.0, 3.0, 0.85], [80.3, 13.1, 2.6, 0.8], [67.0, 24.9, 2.8, 0.85],
  [74.3, 31.5, 3.2, 0.9], [90.4, 23.8, 2.8, 0.85],
  // East & Southeast Asia
  [116.4, 39.9, 4.5, 1.0], [121.4, 31.2, 4.6, 1.0], [113.3, 23.1, 4.0, 1.0],
  [104.1, 30.6, 3.5, 0.85], [114.3, 30.6, 3.6, 0.9], [126.9, 37.5, 2.8, 1.0],
  [139.7, 35.7, 3.4, 1.0], [135.5, 34.7, 2.8, 0.95], [121.5, 25.0, 2.0, 0.9],
  [100.5, 13.7, 2.8, 0.9], [106.7, 10.8, 2.4, 0.85], [103.8, 1.3, 2.2, 0.9],
  [106.8, -6.2, 3.2, 0.9], [121.0, 14.6, 2.4, 0.85],
  // Oceania
  [151.2, -33.9, 2.4, 0.9], [144.9, -37.8, 2.4, 0.85], [153.0, -27.5, 2.0, 0.75],
  [174.7, -36.8, 1.8, 0.7],
];

function createNightLightsTexture(
  width: number,
  height: number,
  landData: Uint8ClampedArray,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // Stamp urban corridors & arterial filaments
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < CITY_HUBS.length; i++) {
    const [lon, lat, radDeg, intensity] = CITY_HUBS[i];
    const cx = ((lon + 180) / 360) * width;
    const cy = ((90 - lat) / 180) * height;
    const rPx = (radDeg / 360) * width;

    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rPx);
    grad.addColorStop(0, `rgba(255, 214, 138, ${0.9 * intensity})`);
    grad.addColorStop(0.35, `rgba(255, 174, 82, ${0.5 * intensity})`);
    grad.addColorStop(0.75, `rgba(218, 120, 42, ${0.14 * intensity})`);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
    ctx.fill();

    // Deterministic satellite town pinpoint sparkles around hub
    for (let k = 0; k < 10; k++) {
      const a = (i * 1.73 + k * 2.39996) % (Math.PI * 2);
      const dist = rPx * (0.22 + ((k * 37 + i * 13) % 100) / 120);
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist * 0.8;
      ctx.fillStyle = `rgba(255, 224, 160, ${0.55 * intensity})`;
      ctx.fillRect(sx, sy, 1.4, 1.4);
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  // Mask strictly to land + break up glow into realistic crisp micro-clusters
  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;
  for (let y = 0; y < height; y++) {
    const lat = 90 - ((y + 0.5) / height) * 180;
    const latRad = (lat * Math.PI) / 180;
    const cosLat = Math.cos(latRad);
    const sinLat = Math.sin(latRad);
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const idx = (rowOff + x) * 4;
      if (d[idx] === 0 && d[idx + 1] === 0) continue;

      const landMask = landData[idx] / 255;
      if (landMask < 0.25) {
        d[idx] = 0;
        d[idx + 1] = 0;
        d[idx + 2] = 0;
        continue;
      }

      const lon = ((x + 0.5) / width) * 360 - 180;
      const lonRad = (lon * Math.PI) / 180;
      const nx = cosLat * Math.cos(lonRad);
      const ny = sinLat;
      const nz = cosLat * Math.sin(lonRad);

      // Granular urban street-grid speckle using high-frequency 3D noise
      const sparkle = noise3(nx * 140, ny * 140, nz * 140);
      const grid = noise3(nx * 55 + 11, ny * 55 - 7, nz * 55 + 3);
      const factor = landMask * smoothstep(0.32, 0.78, sparkle * 0.65 + grid * 0.35);

      d[idx] = Math.min(255, Math.round(d[idx] * factor * 1.35));
      d[idx + 1] = Math.min(255, Math.round(d[idx + 1] * factor * 1.2));
      d[idx + 2] = Math.min(255, Math.round(d[idx + 2] * factor * 1.05));
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createSurfaceTextures(maxAnisotropy: number): {
  albedoTex: THREE.CanvasTexture;
  bumpTex: THREE.CanvasTexture;
  roughnessTex: THREE.CanvasTexture;
  nightTex: THREE.CanvasTexture;
} {
  const width = 1536;
  const height = 768;

  const { landData, shelfData } = drawLandMask(width, height);
  const nightTex = createNightLightsTexture(width, height, landData, maxAnisotropy);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(width, height);
  const aBuf = aImg.data;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(width, height);
  const bBuf = bImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(width, height);
  const rBuf = rImg.data;

  for (let y = 0; y < height; y++) {
    const lat = 90 - ((y + 0.5) / height) * 180;
    const absLat = Math.abs(lat);
    const latRad = (lat * Math.PI) / 180;
    const cosLat = Math.cos(latRad);
    const sinLat = Math.sin(latRad);
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const idx = (rowOff + x) * 4;
      const lon = ((x + 0.5) / width) * 360 - 180;
      const lonRad = (lon * Math.PI) / 180;

      // Unit sphere coordinates (seamless wrapping across +-180 deg)
      const sx = cosLat * Math.cos(lonRad);
      const sy = sinLat;
      const sz = cosLat * Math.sin(lonRad);

      const landMask = landData[idx] / 255;
      const shelfMask = shelfData[idx] / 255;

      // Multi-scale 3D spherical fBm for organic terrain, ridges, and ocean bathymetry
      const macroNoise = fbm3(sx * 4.2 + 3.1, sy * 4.2 - 1.7, sz * 4.2 + 2.4, 3);
      const detailNoise = fbm3(sx * 18.0 - 5.2, sy * 18.0 + 4.1, sz * 18.0 - 2.9, 3);
      const ridgeNoise = 1 - Math.abs(noise3(sx * 24.0 + 1.5, sy * 24.0 + 3.2, sz * 24.0 - 4.8) * 2 - 1);

      if (landMask < 0.45) {
        // --- OCEAN + CONTINENTAL SHELVES + POLAR SEA ICE ---
        const shelf = smoothstep(0.06, 0.72, shelfMask);
        const depth = clamp01(macroNoise * 0.65 + detailNoise * 0.35);

        // Deep abyssal navy -> mid-ocean sapphire -> shallow turquoise shelf
        let r = 5 + depth * 9 + shelf * 22;
        let g = 22 + depth * 22 + shelf * 68;
        let b = 48 + depth * 36 + shelf * 72;

        // Polar Arctic sea-ice pack & Antarctic coastal pack ice
        const iceThreshold = lat > 0 ? 74 + macroNoise * 9 : 66 + macroNoise * 7;
        const seaIce = smoothstep(iceThreshold - 3.5, iceThreshold + 4.0, absLat);
        if (seaIce > 0.01) {
          r = r + (220 - r) * seaIce;
          g = g + (232 - g) * seaIce;
          b = b + (242 - b) * seaIce;
        }

        const rough = Math.round((0.23 + seaIce * 0.25 + (1 - shelf) * 0.03) * 255);
        aBuf[idx] = Math.round(clamp01(r / 255) * 255);
        aBuf[idx + 1] = Math.round(clamp01(g / 255) * 255);
        aBuf[idx + 2] = Math.round(clamp01(b / 255) * 255);
        aBuf[idx + 3] = 255;

        const oceanBump = Math.round(seaIce * 22);
        bBuf[idx] = oceanBump;
        bBuf[idx + 1] = oceanBump;
        bBuf[idx + 2] = oceanBump;
        bBuf[idx + 3] = 255;

        rBuf[idx] = rough;
        rBuf[idx + 1] = rough;
        rBuf[idx + 2] = rough;
        rBuf[idx + 3] = 255;
      } else {
        // --- LANDMASSES: REALISTIC BIOMES, MOUNTAIN RANGES & ICE CAPS ---
        // Regional major desert belts
        const saharaArabia = gauss2(lon, lat, 18, 22, 34, 11) + gauss2(lon, lat, 47, 23, 14, 9);
        const centralAsiaDesert = gauss2(lon, lat, 64, 41, 14, 7) + gauss2(lon, lat, 96, 41, 16, 7);
        const outback = gauss2(lon, lat, 132, -24, 14, 8);
        const namibKalahari = gauss2(lon, lat, 18, -23, 7, 7);
        const sonoranMojave = gauss2(lon, lat, -112, 31, 9, 7);
        const atacamaPatagonia = gauss2(lon, lat, -68, -24, 4, 10) + gauss2(lon, lat, -68, -44, 5, 8);
        const aridity = clamp01(
          saharaArabia * 1.15 +
            centralAsiaDesert * 0.95 +
            outback * 1.0 +
            namibKalahari * 0.85 +
            sonoranMojave * 0.85 +
            atacamaPatagonia * 0.75 +
            (macroNoise - 0.52) * 0.45
        );

        // Major equatorial rainforests (Amazon, Congo, SE Asia)
        const rainforest = clamp01(
          gauss2(lon, lat, -62, -4, 16, 10) +
            gauss2(lon, lat, 21, 0, 12, 8) +
            gauss2(lon, lat, 112, 1, 20, 9) +
            (1 - aridity) * smoothstep(22, 4, absLat) * 0.5
        );

        // Major mountain belts (Himalayas/Tibet, Andes, Rockies, Alps/Caucasus, East Africa)
        const himalaya = gauss2(lon, lat, 86, 33, 15, 7);
        const andes = gauss2(lon, lat, -70, -18, 4.5, 24);
        const rockies = gauss2(lon, lat, -114, 47, 8, 16);
        const alpsCaucasus = gauss2(lon, lat, 11, 46, 7, 3) + gauss2(lon, lat, 44, 42, 6, 3);
        const mountainMask = clamp01(himalaya * 1.2 + andes * 0.95 + rockies * 0.8 + alpsCaucasus * 0.8);

        const elevation = clamp01(
          0.18 +
            macroNoise * 0.25 +
            detailNoise * 0.22 +
            mountainMask * (0.35 + ridgeNoise * 0.42)
        );

        // Base vegetated temperate land (rich olive-forest green)
        let r = 38 + detailNoise * 26;
        let g = 68 + detailNoise * 28;
        let b = 34 + detailNoise * 16;

        // Boreal taiga darkening & northern tundra transition
        const boreal = smoothstep(46, 60, absLat) * (1 - smoothstep(64, 74, absLat));
        r = r * (1 - boreal * 0.35) + 34 * boreal * 0.35;
        g = g * (1 - boreal * 0.25) + 52 * boreal * 0.25;

        const tundra = smoothstep(61, 71, absLat);
        r = r * (1 - tundra) + 96 * tundra;
        g = g * (1 - tundra) + 98 * tundra;
        b = b * (1 - tundra) + 74 * tundra;

        // Lush tropical jungle
        r = r * (1 - rainforest * 0.75) + 22 * rainforest * 0.75;
        g = g * (1 - rainforest * 0.75) + 58 * rainforest * 0.75;
        b = b * (1 - rainforest * 0.75) + 24 * rainforest * 0.75;

        // Warm ochre/rust desert sands & plateaus
        const outbackWarmth = clamp01(outback * 1.1);
        const sandR = 178 + detailNoise * 38 + outbackWarmth * 14;
        const sandG = 144 + detailNoise * 30 - outbackWarmth * 34;
        const sandB = 98 + detailNoise * 22 - outbackWarmth * 34;
        r = r * (1 - aridity) + sandR * aridity;
        g = g * (1 - aridity) + sandG * aridity;
        b = b * (1 - aridity) + sandB * aridity;

        // Exposed granite/slate ridges at high elevation
        const rockFactor = smoothstep(0.54, 0.78, elevation);
        const rockVal = 92 + ridgeNoise * 42;
        r = r * (1 - rockFactor) + rockVal * rockFactor;
        g = g * (1 - rockFactor) + (rockVal - 4) * rockFactor;
        b = b * (1 - rockFactor) + (rockVal - 8) * rockFactor;

        // Snow peaks + Antarctica + Greenland ice sheets
        const alpineSnow = smoothstep(0.75, 0.90, elevation);
        const greenlandIce = gauss2(lon, lat, -42, 72, 13, 8) * 0.95;
        const antarcticaIce = smoothstep(64, 71, -lat);
        const snow = clamp01(Math.max(alpineSnow, greenlandIce, antarcticaIce));

        if (snow > 0.01) {
          const iceShade = 224 + detailNoise * 26;
          r = r * (1 - snow) + iceShade * snow;
          g = g * (1 - snow) + (iceShade + 4) * snow;
          b = b * (1 - snow) + Math.min(255, iceShade + 10) * snow;
        }

        // Subtle coastal darkening near shoreline for sharp definition
        const coastBlend = smoothstep(0.45, 0.95, landMask);
        r *= 0.86 + 0.14 * coastBlend;
        g *= 0.86 + 0.14 * coastBlend;
        b *= 0.86 + 0.14 * coastBlend;

        aBuf[idx] = Math.round(clamp01(r / 255) * 255);
        aBuf[idx + 1] = Math.round(clamp01(g / 255) * 255);
        aBuf[idx + 2] = Math.round(clamp01(b / 255) * 255);
        aBuf[idx + 3] = 255;

        const bumpVal = Math.round(clamp01(0.15 + elevation * 0.85) * 255);
        bBuf[idx] = bumpVal;
        bBuf[idx + 1] = bumpVal;
        bBuf[idx + 2] = bumpVal;
        bBuf[idx + 3] = 255;

        const landRough = Math.round((0.88 - snow * 0.36) * 255);
        rBuf[idx] = landRough;
        rBuf[idx + 1] = landRough;
        rBuf[idx + 2] = landRough;
        rBuf[idx + 3] = 255;
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.ClampToEdgeWrapping;
  albedoTex.anisotropy = Math.min(8, maxAnisotropy);

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.colorSpace = THREE.NoColorSpace;
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.ClampToEdgeWrapping;
  bumpTex.anisotropy = Math.min(8, maxAnisotropy);

  const roughnessTex = new THREE.CanvasTexture(roughCanvas);
  roughnessTex.colorSpace = THREE.NoColorSpace;
  roughnessTex.wrapS = THREE.RepeatWrapping;
  roughnessTex.wrapT = THREE.ClampToEdgeWrapping;
  roughnessTex.anisotropy = Math.min(8, maxAnisotropy);

  return { albedoTex, bumpTex, roughnessTex, nightTex };
}

function createCloudTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const buf = img.data;

  for (let y = 0; y < height; y++) {
    const lat = 90 - ((y + 0.5) / height) * 180;
    const absLat = Math.abs(lat);
    const latRad = (lat * Math.PI) / 180;
    const cosLat = Math.cos(latRad);
    const sinLat = Math.sin(latRad);
    const rowOff = y * width;

    // Trade-wind & storm-track planetary latitude modulation (ITCZ + mid-latitude cyclones)
    const itcz = Math.exp(-Math.pow(lat / 11, 2)) * 0.16;
    const stormBelt = Math.exp(-Math.pow((absLat - 48) / 15, 2)) * 0.22;
    const subtropicalClear = Math.exp(-Math.pow((absLat - 25) / 9, 2)) * 0.11;

    for (let x = 0; x < width; x++) {
      const idx = (rowOff + x) * 4;
      const lon = ((x + 0.5) / width) * 360 - 180;
      const lonRad = (lon * Math.PI) / 180;

      const sx = cosLat * Math.cos(lonRad);
      const sy = sinLat;
      const sz = cosLat * Math.sin(lonRad);

      // Domain-warped 3D spherical fBm for realistic swirling weather fronts
      const warpX = fbm3(sx * 3.1 + 7.2, sy * 3.1 - 2.1, sz * 3.1 + 4.4, 2) - 0.5;
      const warpZ = fbm3(sx * 3.1 - 3.6, sy * 3.1 + 6.1, sz * 3.1 - 1.9, 2) - 0.5;

      const base = fbm3(
        (sx + warpX * 0.55) * 4.8,
        (sy + warpZ * 0.35) * 5.6,
        (sz + warpZ * 0.55) * 4.8,
        4
      );
      const wisp = fbm3(sx * 16.0 - warpZ * 1.4, sy * 16.0, sz * 16.0 + warpX * 1.4, 2);

      const density = base * 0.72 + wisp * 0.28 + itcz + stormBelt - subtropicalClear;
      const alpha = smoothstep(0.51, 0.78, density);

      buf[idx] = 246;
      buf[idx + 1] = 250;
      buf[idx + 2] = 255;
      buf[idx + 3] = Math.round(alpha * 228);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createRealisticEarth(maxAnisotropy: number): RealisticEarthAssembly {
  const group = new THREE.Group();
  // Apply realistic 23.4 degree obliquity
  group.rotation.z = EARTH_AXIAL_TILT_RAD;

  const { albedoTex, bumpTex, roughnessTex, nightTex } = createSurfaceTextures(maxAnisotropy);
  const cloudTex = createCloudTexture(maxAnisotropy);

  const earthUniforms = {
    uNightMap: { value: nightTex },
    uSunDir: { value: EARTH_SUN_DIR.clone() },
    uFlareIntensity: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  // 1. Primary Earth Globe (Albedo + Bump + Ocean Specular Roughness + Night Lights + Polar Aurora)
  const surfaceGeo = new THREE.SphereGeometry(EARTH_RADIUS, 72, 72);
  const surfaceMat = new THREE.MeshStandardMaterial({
    map: albedoTex,
    bumpMap: bumpTex,
    bumpScale: 0.036,
    roughnessMap: roughnessTex,
    roughness: 1.0,
    metalness: 0.04,
    envMapIntensity: 0.2,
  });

  surfaceMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightMap = earthUniforms.uNightMap;
    shader.uniforms.uSunDir = earthUniforms.uSunDir;
    shader.uniforms.uFlareIntensity = earthUniforms.uFlareIntensity;
    shader.uniforms.uTime = earthUniforms.uTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vEarthWorldNormal;
        varying vec3 vEarthObjNormal;
        varying vec2 vEarthUv;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vEarthWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vEarthObjNormal = normalize( objectNormal );
        vEarthUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uNightMap;
        uniform vec3 uSunDir;
        uniform float uFlareIntensity;
        uniform float uTime;
        varying vec3 vEarthWorldNormal;
        varying vec3 vEarthObjNormal;
        varying vec2 vEarthUv;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 ewNorm = normalize( vEarthWorldNormal );
        vec3 sunDirN = normalize( uSunDir );
        float sunDot = dot( ewNorm, sunDirN );

        // Night-side city lights illuminated across terminator shadow
        float nightMask = smoothstep( 0.06, -0.22, sunDot );
        vec3 cityLights = texture2D( uNightMap, vEarthUv ).rgb;
        totalEmissiveRadiance += cityLights * nightMask * 1.45;

        // Subtle Rayleigh twilight scatter band along day/night terminator
        float terminatorGlow = exp( -pow( ( sunDot + 0.015 ) * 8.0, 2.0 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.22, 0.92, 0.78 ), terminatorGlow * 0.35 );

        // Inner orbital horizon atmospheric Fresnel haze on sunlit limb
        float rimFresnel = pow( 1.0 - max( 0.0, dot( normalize( vViewPosition ), normalize( normal ) ) ), 3.2 );
        float dayLimb = smoothstep( -0.28, 0.4, sunDot );
        vec3 atmoLimbColor = mix( vec3( 0.20, 0.56, 0.98 ), vec3( 0.62, 0.85, 1.0 ), rimFresnel );
        totalEmissiveRadiance += atmoLimbColor * rimFresnel * dayLimb * 0.58;

        // Geomagnetic polar aurora oval intensified during Solar Flare Event
        if ( uFlareIntensity > 0.005 ) {
          float latAbs = abs( vEarthObjNormal.y );
          float oval = exp( -pow( ( latAbs - 0.90 ) * 20.0, 2.0 ) );
          float lonAng = atan( vEarthObjNormal.z, vEarthObjNormal.x );
          float curtain = 0.55 + 0.45 * sin( lonAng * 8.0 + uTime * 3.4 ) * cos( lonAng * 3.0 - uTime * 2.1 );
          vec3 auroraColor = mix( vec3( 0.14, 0.96, 0.62 ), vec3( 0.45, 0.58, 1.0 ), 0.35 + 0.35 * sin( lonAng * 5.0 - uTime * 2.5 ) );
          totalEmissiveRadiance += auroraColor * oval * curtain * uFlareIntensity * 0.95;
        }`
      );
  };

  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  // Orient Prime Meridian toward camera/initial view nicely
  surfaceMesh.rotation.y = -Math.PI * 0.35;
  group.add(surfaceMesh);

  // 2. Volumetric Drifting Cloud Layer
  const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.015, 64, 64);
  const cloudMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    transparent: true,
    depthWrite: false,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.12,
    opacity: 0.92,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.rotation.y = -Math.PI * 0.35;
  group.add(cloudMesh);

  // 3. Outer Rayleigh Atmospheric Scattering Shell (BackSide Fresnel Halo)
  const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.095, 64, 64);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: earthUniforms.uSunDir,
      uFlareIntensity: earthUniforms.uFlareIntensity,
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4( position, 1.0 );
        vWorldNormal = normalize( mat3( modelMatrix ) * normal );
        vViewDir = normalize( cameraPosition - worldPos.xyz );
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uFlareIntensity;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 n = normalize( vWorldNormal );
        vec3 v = normalize( vViewDir );
        float ndotv = max( 0.0, -dot( n, v ) );
        float rim = smoothstep( 0.0, 0.43, ndotv );
        float glow = pow( rim, 2.2 );

        float sunLit = smoothstep( -0.35, 0.48, dot( n, normalize( uSunDir ) ) );
        vec3 dayAtmo = vec3( 0.28, 0.66, 1.0 );
        vec3 flareTint = vec3( 0.50, 0.85, 0.95 );
        vec3 color = mix( dayAtmo, flareTint, clamp( uFlareIntensity * 0.45, 0.0, 0.45 ) );
        float alpha = glow * ( 0.14 + 0.72 * sunLit + uFlareIntensity * 0.18 );
        gl_FragColor = vec4( color, clamp( alpha, 0.0, 0.88 ) );
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
  group.add(atmosphereMesh);

  let flareVal = 0;

  return {
    group,
    surfaceMesh,
    cloudMesh,
    atmosphereMesh,
    update: (delta, elapsed, speedMult, isFlare) => {
      surfaceMesh.rotation.y += delta * speedMult * 0.018;
      cloudMesh.rotation.y += delta * speedMult * 0.026;
      flareVal = THREE.MathUtils.damp(flareVal, isFlare ? 1.0 : 0.0, 4, delta);
      earthUniforms.uFlareIntensity.value = flareVal;
      earthUniforms.uTime.value = elapsed;
    },
    dispose: () => {
      surfaceGeo.dispose();
      surfaceMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      albedoTex.dispose();
      bumpTex.dispose();
      roughnessTex.dispose();
      nightTex.dispose();
      cloudTex.dispose();
    },
  };
}
