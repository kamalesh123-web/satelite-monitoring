import * as THREE from 'three';
import type { MissionId } from '../types/mission';

export function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export {
  createRealisticEarth,
  EARTH_SUN_DIR,
  type RealisticEarthAssembly,
} from './earthBuilder';

export function createSolarPanelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0D262B';
    ctx.fillRect(0, 0, size, size);

    // Solar cell grid lines
    ctx.strokeStyle = '#3A7D8C';
    ctx.lineWidth = 2;
    for (let x = 0; x <= size; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    ctx.strokeStyle = '#1E4C55';
    ctx.lineWidth = 1;
    for (let y = 0; y <= size; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export {
  createAsteroidBelt,
  createAuxSatelliteConstellation,
  createCometSystem,
  createStarfieldSystem,
  type AsteroidBeltSystem,
  type AuxConstellationSystem,
  type CometSystem,
  type StarfieldSystem,
} from './spaceEnvironment';

export interface SpacecraftAssembly {
  root: THREE.Group;
  craftGroup: THREE.Group;
  haloMesh: THREE.Mesh;
  dispose: () => void;
}

export function createSpacecraftAssembly(
  missionId: MissionId,
  accentHex: string,
  solarTex: THREE.CanvasTexture
): SpacecraftAssembly {
  const root = new THREE.Group();
  const craftGroup = new THREE.Group();
  craftGroup.userData.missionId = missionId;

  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Primary Hexagonal Gold MLI Thermal Foil Bus
  const busGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.28, 6);
  const busMat = new THREE.MeshStandardMaterial({
    color: 0xd9a05b,
    metalness: 0.88,
    roughness: 0.24,
  });
  const busMesh = new THREE.Mesh(busGeo, busMat);
  busMesh.rotation.z = Math.PI / 2;
  craftGroup.add(busMesh);
  disposables.push(busGeo, busMat);

  // 2. Titanium Structural Collar
  const collarGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.07, 12);
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0xa2b0ae,
    metalness: 0.85,
    roughness: 0.35,
  });
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.rotation.z = Math.PI / 2;
  collarMesh.position.x = 0.08;
  craftGroup.add(collarMesh);
  disposables.push(collarGeo, collarMat);

  // 3. Parabolic Ka-Band High-Gain Dish (LatheGeometry)
  const dishPoints: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) {
    const r = (i / 8) * 0.22;
    const y = r * r * 1.9;
    dishPoints.push(new THREE.Vector2(r, y));
  }
  const dishGeo = new THREE.LatheGeometry(dishPoints, 20);
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xe4e8e7,
    metalness: 0.65,
    roughness: 0.22,
    side: THREE.DoubleSide,
  });
  const dishMesh = new THREE.Mesh(dishGeo, dishMat);
  dishMesh.rotation.z = -Math.PI / 2;
  dishMesh.position.set(0.22, 0.05, 0);
  craftGroup.add(dishMesh);
  disposables.push(dishGeo, dishMat);

  // Feed horn mast inside dish
  const mastGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.14, 8);
  const mastMesh = new THREE.Mesh(mastGeo, collarMat);
  mastMesh.rotation.z = -Math.PI / 2;
  mastMesh.position.set(0.28, 0.05, 0);
  craftGroup.add(mastMesh);
  disposables.push(mastGeo);

  // 4. Dual Articulated Solar Array Wings
  const wingGeo = new THREE.BoxGeometry(0.16, 0.014, 0.56);
  const wingMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    metalness: 0.35,
    roughness: 0.22,
  });
  const leftWing = new THREE.Mesh(wingGeo, wingMat);
  leftWing.position.set(0, 0, -0.44);
  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.position.set(0, 0, 0.44);
  craftGroup.add(leftWing, rightWing);
  disposables.push(wingGeo, wingMat);

  // Solar wing support boom
  const boomGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.38, 8);
  const boomMesh = new THREE.Mesh(boomGeo, collarMat);
  boomMesh.rotation.x = Math.PI / 2;
  craftGroup.add(boomMesh);
  disposables.push(boomGeo);

  // 5. Aft Ion Thruster Nozzle
  const nozzleGeo = new THREE.CylinderGeometry(0.04, 0.08, 0.1, 12);
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0x3b4443,
    metalness: 0.8,
    roughness: 0.42,
  });
  const nozzleMesh = new THREE.Mesh(nozzleGeo, nozzleMat);
  nozzleMesh.rotation.z = Math.PI / 2;
  nozzleMesh.position.set(-0.18, 0, 0);
  craftGroup.add(nozzleMesh);
  disposables.push(nozzleGeo, nozzleMat);

  // 6. Cryogenic Optical Sensor Barrel + Accent Lens
  const scopeGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.18, 12);
  const scopeMat = new THREE.MeshStandardMaterial({
    color: 0x1b2322,
    metalness: 0.3,
    roughness: 0.65,
  });
  const scopeMesh = new THREE.Mesh(scopeGeo, scopeMat);
  scopeMesh.position.set(-0.02, 0.16, 0);
  craftGroup.add(scopeMesh);
  disposables.push(scopeGeo, scopeMat);

  const lensGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.02, 12);
  const lensMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.1,
    roughness: 0.1,
    metalness: 0.2,
  });
  const lensMesh = new THREE.Mesh(lensGeo, lensMat);
  lensMesh.position.set(-0.02, 0.25, 0);
  craftGroup.add(lensMesh);
  disposables.push(lensGeo, lensMat);

  // 7. Active Selection Halo Ring
  const haloGeo = new THREE.TorusGeometry(0.55, 0.016, 12, 48);
  const haloMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.85,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.rotation.x = Math.PI / 2;
  craftGroup.add(haloMesh);
  disposables.push(haloGeo, haloMat);

  root.add(craftGroup);

  return {
    root,
    craftGroup,
    haloMesh,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
