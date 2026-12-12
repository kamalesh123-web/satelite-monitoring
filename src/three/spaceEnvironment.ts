import * as THREE from 'three';
import { EARTH_SUN_DIR } from './earthBuilder';

// Module-scope reusable math objects for zero-GC animation ticks
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _tailDir = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

function createSoftGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
    grad.addColorStop(0, innerHex);
    grad.addColorStop(0.28, midHex);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface StarfieldSystem {
  group: THREE.Group;
  update: (delta: number, speedMult: number) => void;
  dispose: () => void;
}

export function createStarfieldSystem(): StarfieldSystem {
  const group = new THREE.Group();

  // 1. Dense deep-sky pinpoint stars with galactic plane clustering (Points)
  const dustCount = 950;
  const positions = new Float32Array(dustCount * 3);
  const colors = new Float32Array(dustCount * 3);
  const color = new THREE.Color();

  for (let i = 0; i < dustCount; i++) {
    // Mix isotropic sky + subtle tilted Milky Way band
    const inBand = i % 3 === 0;
    const u = ((i * 0.61803398875) % 1) * 2 - 1;
    const phi = inBand ? Math.acos(u * 0.32) : Math.acos(u);
    const theta = ((i * 2.3999632297) % (Math.PI * 2));
    const r = 34 + ((i * 19) % 36);

    let x = r * Math.sin(phi) * Math.cos(theta);
    let y = r * Math.cos(phi);
    let z = r * Math.sin(phi) * Math.sin(theta);

    if (inBand) {
      // Tilt galactic band 38 deg
      const tilt = 0.66;
      const ny = y * Math.cos(tilt) - z * Math.sin(tilt);
      const nz = y * Math.sin(tilt) + z * Math.cos(tilt);
      y = ny;
      z = nz;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const spectral = (i * 7) % 10;
    if (spectral <= 1) {
      color.set('#9AC8FF'); // O/B blue-white
    } else if (spectral <= 3) {
      color.set('#FFE0B2'); // K/M warm amber
    } else {
      color.set('#EBF0F7'); // A/F/G white
    }
    const brightness = 0.55 + ((i * 13) % 10) * 0.045;
    colors[i * 3] = color.r * brightness;
    colors[i * 3 + 1] = color.g * brightness;
    colors[i * 3 + 2] = color.b * brightness;
  }

  const pointsGeo = new THREE.BufferGeometry();
  pointsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pointsGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const starTex = createSoftGlowTexture('rgba(255,255,255,1)', 'rgba(210,230,255,0.45)');
  const pointsMat = new THREE.PointsMaterial({
    size: 0.36,
    map: starTex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    sizeAttenuation: true,
  });
  const starPoints = new THREE.Points(pointsGeo, pointsMat);
  group.add(starPoints);

  // 2. Hero bright navigational stars (InstancedMesh)
  const heroCount = 120;
  const heroGeo = new THREE.OctahedronGeometry(0.06, 0);
  const heroMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const heroStars = new THREE.InstancedMesh(heroGeo, heroMat, heroCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < heroCount; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / heroCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 28 + ((i * 23) % 28);

    dummy.position.set(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.sin(phi) * Math.sin(theta),
      r * Math.cos(phi)
    );
    const s = 0.6 + ((i * 11) % 8) * 0.12;
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    heroStars.setMatrixAt(i, dummy.matrix);

    const warmth = (i % 7) / 7;
    if (warmth > 0.72) {
      color.set('#FFD7A8');
    } else if (warmth < 0.28) {
      color.set('#B4DCFF');
    } else {
      color.set('#F4F6FA');
    }
    heroStars.setColorAt(i, color);
  }
  heroStars.instanceMatrix.needsUpdate = true;
  if (heroStars.instanceColor) heroStars.instanceColor.needsUpdate = true;
  heroStars.computeBoundingSphere();
  group.add(heroStars);

  return {
    group,
    update: (delta, speedMult) => {
      group.rotation.y += delta * speedMult * 0.004;
    },
    dispose: () => {
      pointsGeo.dispose();
      pointsMat.dispose();
      starTex.dispose();
      heroGeo.dispose();
      heroMat.dispose();
    },
  };
}

export interface AuxConstellationSystem {
  group: THREE.Group;
  update: (delta: number, speedMult: number) => void;
  dispose: () => void;
}

interface AuxSatSpec {
  radius: number;
  inclinationDeg: number;
  ascNodeDeg: number;
  angle: number;
  speed: number;
  accentHex: string;
}

const AUX_SATELLITES: AuxSatSpec[] = [
  { radius: 2.15, inclinationDeg: 82, ascNodeDeg: 25, angle: 0.4, speed: 0.48, accentHex: '#63E6BE' },
  { radius: 2.32, inclinationDeg: 53, ascNodeDeg: 145, angle: 2.2, speed: 0.42, accentHex: '#74C0FC' },
  { radius: 2.95, inclinationDeg: 18, ascNodeDeg: 260, angle: 4.1, speed: 0.31, accentHex: '#FFD43B' },
  { radius: 3.95, inclinationDeg: 64, ascNodeDeg: 310, angle: 1.3, speed: 0.22, accentHex: '#A5F3FC' },
  { radius: 4.85, inclinationDeg: 8, ascNodeDeg: 85, angle: 5.0, speed: 0.16, accentHex: '#FFB68E' },
];

export function createAuxSatelliteConstellation(solarTex: THREE.CanvasTexture): AuxConstellationSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Shared micro-satellite geometries & materials
  const busGeo = new THREE.BoxGeometry(0.11, 0.09, 0.11);
  const busMat = new THREE.MeshStandardMaterial({
    color: 0xd0d7de,
    metalness: 0.85,
    roughness: 0.28,
  });
  const foilGeo = new THREE.BoxGeometry(0.08, 0.092, 0.08);
  const foilMat = new THREE.MeshStandardMaterial({
    color: 0xd49b4b,
    metalness: 0.9,
    roughness: 0.22,
  });
  const wingGeo = new THREE.BoxGeometry(0.08, 0.008, 0.24);
  const wingMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    metalness: 0.35,
    roughness: 0.25,
  });
  const mastGeo = new THREE.CylinderGeometry(0.008, 0.012, 0.09, 6);
  const beaconGeo = new THREE.SphereGeometry(0.018, 8, 8);
  disposables.push(busGeo, busMat, foilGeo, foilMat, wingGeo, wingMat, mastGeo, beaconGeo);

  const states: Array<{
    spec: AuxSatSpec;
    craft: THREE.Group;
    beaconMat: THREE.MeshBasicMaterial;
  }> = [];

  for (const spec of AUX_SATELLITES) {
    const planePivot = new THREE.Group();
    planePivot.rotation.y = THREE.MathUtils.degToRad(spec.ascNodeDeg);
    planePivot.rotation.x = THREE.MathUtils.degToRad(spec.inclinationDeg);

    // Subtle thin orbital guide ring
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 72; i++) {
      const th = (i / 72) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(th) * spec.radius, 0, Math.sin(th) * spec.radius));
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color: spec.accentHex,
      transparent: true,
      opacity: 0.11,
    });
    const ring = new THREE.LineLoop(lineGeo, lineMat);
    planePivot.add(ring);
    disposables.push(lineGeo, lineMat);

    // 5-part micro-satellite assembly
    const craft = new THREE.Group();
    const bus = new THREE.Mesh(busGeo, busMat);
    const foil = new THREE.Mesh(foilGeo, foilMat);
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.z = -0.19;
    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.z = 0.19;
    const mast = new THREE.Mesh(mastGeo, busMat);
    mast.position.y = 0.07;

    const beaconMat = new THREE.MeshBasicMaterial({ color: spec.accentHex });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.y = 0.12;
    disposables.push(beaconMat);

    craft.add(bus, foil, leftWing, rightWing, mast, beacon);
    planePivot.add(craft);
    group.add(planePivot);

    states.push({ spec: { ...spec }, craft, beaconMat });
  }

  return {
    group,
    update: (delta, speedMult) => {
      for (const st of states) {
        st.spec.angle += delta * speedMult * st.spec.speed;
        const a = st.spec.angle;
        st.craft.position.set(Math.cos(a) * st.spec.radius, 0, Math.sin(a) * st.spec.radius);
        st.craft.rotation.y = -a + Math.PI / 2;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export interface AsteroidBeltSystem {
  mesh: THREE.InstancedMesh;
  update: (delta: number, speedMult: number) => void;
  dispose: () => void;
}

interface AsteroidState {
  radius: number;
  angle: number;
  speed: number;
  inclination: number;
  ascNode: number;
  yOffset: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  sx: number;
  sy: number;
  sz: number;
}

function createCraggyRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    // Deterministic rocky vertex displacement based on direction
    const n =
      0.82 +
      0.24 * Math.sin(vx * 3.7 + vy * 2.3) * Math.cos(vz * 4.1 - vx * 1.9) +
      0.12 * Math.sin(vy * 5.9 + vz * 3.3);
    posAttr.setXYZ(i, vx * n, vy * n, vz * n);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createAsteroidBelt(): AsteroidBeltSystem {
  const count = 48;
  const rockGeo = createCraggyRockGeometry();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.14,
    flatShading: true,
  });

  const mesh = new THREE.InstancedMesh(rockGeo, rockMat, count);
  mesh.frustumCulled = false;

  const states: AsteroidState[] = [];
  const tint = new THREE.Color();

  for (let i = 0; i < count; i++) {
    // Deterministic seeded distribution across outer space corridor (r = 6.6 .. 13.5)
    const rNorm = ((i * 37) % 100) / 100;
    const radius = 6.6 + rNorm * 6.9;
    const angle = ((i * 2.39996) % (Math.PI * 2));
    const speed = (0.045 + (1 - rNorm) * 0.055) * (i % 5 === 0 ? 1.25 : 1);
    const inclination = (((i * 53) % 100) / 100 - 0.5) * 0.95; // spread across orbital inclinations
    const ascNode = ((i * 1.618) % (Math.PI * 2));
    const yOffset = (((i * 29) % 100) / 100 - 0.5) * 1.4;

    const baseScale = 0.055 + ((i * 17) % 12) * 0.01;
    const sx = baseScale * (0.8 + ((i * 11) % 5) * 0.14);
    const sy = baseScale * (0.65 + ((i * 7) % 5) * 0.13);
    const sz = baseScale * (0.85 + ((i * 13) % 5) * 0.12);

    states.push({
      radius,
      angle,
      speed,
      inclination,
      ascNode,
      yOffset,
      rotX: i * 0.7,
      rotY: i * 1.1,
      rotZ: i * 0.4,
      spinX: (0.2 + ((i * 13) % 10) * 0.08) * (i % 2 === 0 ? 1 : -1),
      spinY: (0.25 + ((i * 19) % 10) * 0.07) * (i % 3 === 0 ? 1 : -1),
      sx,
      sy,
      sz,
    });

    // Silicate / carbonaceous / metallic asteroid albedo tints
    const palette = i % 4;
    if (palette === 0) tint.set('#6E655B');
    else if (palette === 1) tint.set('#52565E');
    else if (palette === 2) tint.set('#847668');
    else tint.set('#4A4744');
    mesh.setColorAt(i, tint);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return {
    mesh,
    update: (delta, speedMult) => {
      for (let i = 0; i < count; i++) {
        const st = states[i];
        st.angle += delta * speedMult * st.speed;
        st.rotX += delta * speedMult * st.spinX;
        st.rotY += delta * speedMult * st.spinY;

        const cx = Math.cos(st.angle) * st.radius;
        const cz = Math.sin(st.angle) * st.radius;

        // Tilt by inclination and rotate by ascending node
        const cosI = Math.cos(st.inclination);
        const sinI = Math.sin(st.inclination);
        const ty = cz * sinI + st.yOffset;
        const tz = cz * cosI;

        const cosO = Math.cos(st.ascNode);
        const sinO = Math.sin(st.ascNode);
        const wx = cx * cosO - tz * sinO;
        const wz = cx * sinO + tz * cosO;

        _pos.set(wx, ty, wz);
        _euler.set(st.rotX, st.rotY, st.rotZ);
        _quat.setFromEuler(_euler);
        _scale.set(st.sx, st.sy, st.sz);
        _mat4.compose(_pos, _quat, _scale);
        mesh.setMatrixAt(i, _mat4);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      rockGeo.dispose();
      rockMat.dispose();
    },
  };
}

export interface CometSystem {
  group: THREE.Group;
  update: (elapsed: number, speedMult: number) => void;
  dispose: () => void;
}

export function createCometSystem(): CometSystem {
  const group = new THREE.Group();
  group.visible = false;

  // 1. Irregular icy comet nucleus
  const nucGeo = createCraggyRockGeometry();
  const nucMat = new THREE.MeshStandardMaterial({
    color: 0xdbeeff,
    emissive: 0x6ecbff,
    emissiveIntensity: 0.45,
    roughness: 0.65,
    metalness: 0.1,
    flatShading: true,
  });
  const nucleus = new THREE.Mesh(nucGeo, nucMat);
  nucleus.scale.set(0.11, 0.085, 0.095);
  group.add(nucleus);

  // 2. Luminous cyan-white coma halo
  const comaTex = createSoftGlowTexture('rgba(235, 252, 255, 1)', 'rgba(110, 215, 255, 0.6)');
  const comaMat = new THREE.SpriteMaterial({
    map: comaTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.95,
  });
  const comaSprite = new THREE.Sprite(comaMat);
  comaSprite.scale.set(0.95, 0.95, 1);
  group.add(comaSprite);

  // 3. Tapered glowing Ion Plasma Tail (points away from velocity + solar wind)
  const ionGeo = new THREE.ConeGeometry(0.16, 4.6, 16, 1, true);
  // Shift cone so apex sits at nucleus (origin) and flares outward along +Y
  ionGeo.translate(0, -2.3, 0);
  ionGeo.rotateX(Math.PI);

  const ionMat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // vUv.y = 1 at apex (nucleus), 0 at wide tail tip
        float along = pow( clamp( vUv.y, 0.0, 1.0 ), 1.85 );
        vec3 col = mix( vec3( 0.35, 0.85, 1.0 ), vec3( 0.92, 0.98, 1.0 ), along );
        gl_FragColor = vec4( col, along * 0.58 * uOpacity );
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const ionTail = new THREE.Mesh(ionGeo, ionMat);
  group.add(ionTail);

  // 4. Warm dusty coma/tail particles trailing behind nucleus
  const dustGeo = new THREE.ConeGeometry(0.24, 3.2, 16, 1, true);
  dustGeo.translate(0, -1.6, 0);
  dustGeo.rotateX(Math.PI);
  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float along = pow( clamp( vUv.y, 0.0, 1.0 ), 2.2 );
        vec3 col = mix( vec3( 1.0, 0.86, 0.68 ), vec3( 0.95, 0.97, 1.0 ), along );
        gl_FragColor = vec4( col, along * 0.36 * uOpacity );
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const dustTail = new THREE.Mesh(dustGeo, dustMat);
  group.add(dustTail);

  const CYCLE_SECONDS = 10.0;
  const TRANSIT_START = 0.35;
  const TRANSIT_END = 4.65;

  return {
    group,
    update: (elapsed, _speedMult) => {
      const cycleIndex = Math.floor(elapsed / CYCLE_SECONDS);
      const phase = elapsed - cycleIndex * CYCLE_SECONDS;

      if (phase < TRANSIT_START || phase > TRANSIT_END) {
        group.visible = false;
        return;
      }

      group.visible = true;
      const u = (phase - TRANSIT_START) / (TRANSIT_END - TRANSIT_START); // 0 -> 1
      const fade = Math.sin(u * Math.PI); // smooth 0 -> 1 -> 0 fade in/out

      // Deterministic trajectory per 10-second cycle safely outside Earth's outer orbit
      const az = (cycleIndex * 1.97) % (Math.PI * 2);
      const inc = (((cycleIndex * 53) % 100) / 100 - 0.5) * 1.05;
      const periapsis = 6.2 + (cycleIndex % 3) * 0.95;

      // Sweeping curved hyperbola-like pass from s = -14.5 to +14.5
      const s = (u * 2 - 1) * 14.5;
      const curveBend = 0.032 * s * s;

      const lx = s;
      const ly = Math.sin(inc) * s * 0.45 + 1.6 * Math.cos(cycleIndex * 1.3);
      const lz = periapsis + curveBend;

      const cosA = Math.cos(az);
      const sinA = Math.sin(az);
      const wx = lx * cosA - lz * sinA;
      const wz = lx * sinA + lz * cosA;
      group.position.set(wx, ly, wz);

      // Compute velocity tangent vector for dust tail
      const ds = 1.0;
      const dLz = 0.064 * s;
      const vx = ds * cosA - dLz * sinA;
      const vz = ds * sinA + dLz * cosA;
      const vy = Math.sin(inc) * 0.45;
      _velDir.set(vx, vy, vz).normalize();

      // Dust tail points opposite velocity
      _tailDir.copy(_velDir).negate();
      _quat.setFromUnitVectors(_upVec, _tailDir);
      dustTail.quaternion.copy(_quat);

      // Ion tail points primarily anti-sunward blended with reverse velocity
      _tailDir.copy(EARTH_SUN_DIR).negate().multiplyScalar(0.65).addScaledVector(_velDir, -0.35).normalize();
      _quat.setFromUnitVectors(_upVec, _tailDir);
      ionTail.quaternion.copy(_quat);

      nucleus.rotation.x = elapsed * 1.8;
      nucleus.rotation.y = elapsed * 1.3;
      comaSprite.scale.setScalar(0.88 + Math.sin(elapsed * 14) * 0.08);
      comaMat.opacity = 0.95 * fade;
      ionMat.uniforms.uOpacity.value = fade;
      dustMat.uniforms.uOpacity.value = fade;
    },
    dispose: () => {
      nucGeo.dispose();
      nucMat.dispose();
      comaTex.dispose();
      comaMat.dispose();
      ionGeo.dispose();
      ionMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
    },
  };
}
