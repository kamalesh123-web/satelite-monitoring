import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MISSION_META, MISSION_ORDER } from '../data/missions';
import {
  createAsteroidBelt,
  createAuxSatelliteConstellation,
  createCometSystem,
  createRealisticEarth,
  createSolarPanelTexture,
  createSpacecraftAssembly,
  createStarfieldSystem,
  detectSoftwareWebGL,
  EARTH_SUN_DIR,
  type SpacecraftAssembly,
} from '../three/orbitalSceneBuilder';
import { spatialAudio } from '../audio/spatialTelemetryAudio';
import type { MissionId, MissionParamMap } from '../types/mission';
import { GroundTrackOverlay } from './GroundTrackOverlay';

interface OrbitalViewport3DProps {
  activeMission: MissionId;
  paramsByMission: MissionParamMap;
  resetSignal: number;
  solarFlareActive?: boolean;
  audioEnabled?: boolean;
  onToggleAudio?: () => void;
  onSelectMission: (id: MissionId) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(8.5, 6.2, 11.4);
const _projVec = new THREE.Vector3();
const _targetWorldPos = new THREE.Vector3();
const _audioCraftPos = new THREE.Vector3();
const _originPos = new THREE.Vector3(0, 0, 0);
const _prevTarget = new THREE.Vector3(0, 0, 0);
const _targetDelta = new THREE.Vector3();

export function OrbitalViewport3D({
  activeMission,
  paramsByMission,
  resetSignal,
  solarFlareActive = false,
  audioEnabled = false,
  onToggleAudio,
  onSelectMission,
}: OrbitalViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<MissionId, HTMLButtonElement | null>>({
    'Kepler-Array': null,
    'Helios-4': null,
    'Europa-Clip': null,
  });

  const [cameraFocus, setCameraFocus] = useState<'core' | 'craft'>('core');
  const [simSpeed, setSimSpeed] = useState<1 | 3>(1);

  // Mutable refs for animation loop so React slider updates never tear down WebGL
  const activeMissionRef = useRef<MissionId>(activeMission);
  const paramsRef = useRef<MissionParamMap>(paramsByMission);
  const flareRef = useRef<boolean>(solarFlareActive);
  const cameraFocusRef = useRef<'core' | 'craft'>(cameraFocus);
  const simSpeedRef = useRef<1 | 3>(simSpeed);
  const onSelectMissionRef = useRef(onSelectMission);
  const targetDistanceRef = useRef<number | null>(null);
  const resetCameraFlagRef = useRef(false);
  const orbitAnglesRef = useRef<Record<MissionId, number>>({
    'Kepler-Array': 0.9,
    'Helios-4': 2.5,
    'Europa-Clip': 4.4,
  });

  const [webglError, setWebglError] = useState(false);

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
    cameraFocusRef.current = cameraFocus;
    if (cameraFocus === 'craft') {
      targetDistanceRef.current = 3.2;
    } else {
      targetDistanceRef.current = DEFAULT_CAMERA_POS.length();
    }
  }, [cameraFocus]);

  useEffect(() => {
    simSpeedRef.current = simSpeed;
  }, [simSpeed]);

  useEffect(() => {
    onSelectMissionRef.current = onSelectMission;
  }, [onSelectMission]);

  useEffect(() => {
    if (resetSignal > 0) {
      setCameraFocus('core');
      cameraFocusRef.current = 'core';
      resetCameraFlagRef.current = true;
      targetDistanceRef.current = null;
    }
  }, [resetSignal]);

  const handleZoomStep = (deltaMultiplier: number) => {
    const minDist = cameraFocus === 'craft' ? 1.6 : 6.5;
    const defaultDist = cameraFocus === 'craft' ? 3.2 : DEFAULT_CAMERA_POS.length();
    const current = targetDistanceRef.current ?? defaultDist;
    targetDistanceRef.current = THREE.MathUtils.clamp(current * deltaMultiplier, minDist, 28);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x080b0b, 1);

    const rect = container.getBoundingClientRect();
    const initW = Math.max(320, rect.width || 640);
    const initH = Math.max(240, rect.height || 384);
    renderer.setSize(initW, initH);
    renderer.domElement.className = 'w-full h-full block cursor-grab active:cursor-grabbing outline-none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06090d);
    scene.fog = new THREE.FogExp2(0x06090d, 0.0055);

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 0.1, 160);
    camera.position.copy(DEFAULT_CAMERA_POS);

    // Studio environment reflection for metallic spacecraft parts
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Realistic orbital lighting rig: sharp directional sunlight + gentle earthshine fill
    const hemiLight = new THREE.HemisphereLight(0x6eb8ff, 0x060a10, 0.36);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff6ea, 3.15);
    sunLight.position.copy(EARTH_SUN_DIR).multiplyScalar(24);
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x4b89c8, 0.32);
    rimLight.position.copy(EARTH_SUN_DIR).multiplyScalar(-14);
    scene.add(rimLight);

    // Rich Deep-Space Starfield (Milky Way dust + bright navigational stars)
    const starfield = createStarfieldSystem();
    scene.add(starfield.group);

    // Shared anisotropy & photorealistic 3D Earth
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const earth = createRealisticEarth(maxAniso);
    scene.add(earth.group);

    // Shared photovoltaic texture
    const solarTex = createSolarPanelTexture(maxAniso);

    // Extra Auxiliary Orbital Satellite Constellation + Asteroid Belt + 10s Comet
    const auxConstellation = createAuxSatelliteConstellation(solarTex);
    scene.add(auxConstellation.group);

    const asteroidBelt = createAsteroidBelt();
    scene.add(asteroidBelt.mesh);

    const cometSystem = createCometSystem();
    scene.add(cometSystem.group);

    // Build 3 tilted orbital rings + 7-part procedural spacecraft assemblies
    const orbitGroups: Record<
      MissionId,
      {
        pivot: THREE.Group;
        ringLine: THREE.LineLoop;
        ringMat: THREE.LineBasicMaterial;
        craft: SpacecraftAssembly;
      }
    > = {} as never;

    const ringDisposables: Array<{ dispose: () => void }> = [];

    for (const id of MISSION_ORDER) {
      const meta = MISSION_META[id];
      const pivot = new THREE.Group();

      // Orbit ring geometry (96 segments)
      const segments = 96;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        pts.push(
          new THREE.Vector3(Math.cos(theta) * meta.orbitRadius, 0, Math.sin(theta) * meta.orbitRadius)
        );
      }
      const ringGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const ringMat = new THREE.LineBasicMaterial({
        color: meta.accentHex,
        transparent: true,
        opacity: id === activeMissionRef.current ? 0.95 : 0.25,
      });
      const ringLine = new THREE.LineLoop(ringGeo, ringMat);
      pivot.add(ringLine);
      ringDisposables.push(ringGeo, ringMat);

      const craft = createSpacecraftAssembly(id, meta.accentHex, solarTex);
      pivot.add(craft.root);

      scene.add(pivot);
      orbitGroups[id] = { pivot, ringLine, ringMat, craft };
    }

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.6;
    controls.maxDistance = 28;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 0.45;
    controls.target.set(0, 0, 0);

    const handleControlStart = () => {
      resetCameraFlagRef.current = false;
      targetDistanceRef.current = null;
    };
    controls.addEventListener('start', handleControlStart);

    // Pre-compile shaders on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ResizeObserver for responsive container sizing
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, entry.contentRect.width);
        const h = Math.max(240, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // WebGL context loss / restore safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const onContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Animation loop with software WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    const orbitAngles = orbitAnglesRef.current;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateSceneAndLabels(delta: number, elapsed: number) {
      const curActive = activeMissionRef.current;
      const allParams = paramsRef.current;
      const isFlare = flareRef.current;
      const speedMult = simSpeedRef.current;
      const focusMode = cameraFocusRef.current;

      // Rotate realistic Earth & cloud sphere continuously, advance stars, asteroids, aux satellites & 10s comet
      if (!reducedMotion) {
        earth.update(delta, elapsed, speedMult, isFlare);
        starfield.update(delta, speedMult);
        auxConstellation.update(delta, speedMult);
        asteroidBelt.update(delta, speedMult);
        cometSystem.update(elapsed, speedMult);
      } else {
        earth.update(0, elapsed, 0, isFlare);
        asteroidBelt.update(0, 0);
      }

      sunLight.intensity = THREE.MathUtils.damp(
        sunLight.intensity,
        isFlare ? 4.2 + Math.sin(elapsed * 9) * 0.45 : 3.15,
        6,
        delta
      );

      const canvasW = container?.clientWidth || initW;
      const canvasH = container?.clientHeight || initH;

      // Update orbits & spacecraft transforms first so camera follow tracks current frame
      for (const id of MISSION_ORDER) {
        const meta = MISSION_META[id];
        const mp = allParams[id];
        const grp = orbitGroups[id];
        const isSelected = id === curActive;

        // Smoothly damp orbital inclination tilt
        const targetTilt = THREE.MathUtils.degToRad(mp.inclination);
        grp.pivot.rotation.x = THREE.MathUtils.damp(grp.pivot.rotation.x, targetTilt, 8, delta);

        // Highlight active orbital ring
        const targetOpacity = isSelected ? 0.95 : 0.24;
        grp.ringMat.opacity = THREE.MathUtils.damp(grp.ringMat.opacity, targetOpacity, 8, delta);

        // Advance spacecraft orbital angle based on velocity parameter and time warp
        if (!reducedMotion) {
          orbitAngles[id] += delta * speedMult * mp.velocity * meta.speedScale;
        }
        const angle = orbitAngles[id];
        const x = Math.cos(angle) * meta.orbitRadius;
        const z = Math.sin(angle) * meta.orbitRadius;

        grp.craft.root.position.set(x, 0, z);
        // Orient spacecraft tangent to orbit + attitude trim
        grp.craft.root.rotation.y = -angle + Math.PI / 2 + THREE.MathUtils.degToRad(mp.yawTrim);
        grp.craft.root.rotation.x = THREE.MathUtils.degToRad(mp.pitchTrim);
        grp.craft.root.rotation.z = THREE.MathUtils.degToRad(mp.rollTrim);

        // Active selection halo visibility & subtle scale breathing
        grp.craft.haloMesh.visible = isSelected;
        if (isSelected) {
          const s = 1 + Math.sin(elapsed * 2.4) * 0.06;
          grp.craft.haloMesh.scale.setScalar(s);
        }
      }

      // Smooth camera target follow or core focus
      _prevTarget.copy(controls.target);
      if (resetCameraFlagRef.current) {
        camera.position.lerp(DEFAULT_CAMERA_POS, Math.min(1, delta * 6));
        controls.target.lerp(_originPos, Math.min(1, delta * 6));
        if (camera.position.distanceTo(DEFAULT_CAMERA_POS) < 0.05) {
          camera.position.copy(DEFAULT_CAMERA_POS);
          controls.target.set(0, 0, 0);
          resetCameraFlagRef.current = false;
        }
      } else {
        if (focusMode === 'craft') {
          orbitGroups[curActive].craft.root.getWorldPosition(_targetWorldPos);
          controls.target.lerp(_targetWorldPos, Math.min(1, delta * 7));
        } else {
          controls.target.lerp(_originPos, Math.min(1, delta * 6));
        }

        _targetDelta.subVectors(controls.target, _prevTarget);
        camera.position.add(_targetDelta);

        if (targetDistanceRef.current !== null) {
          _targetDelta.subVectors(camera.position, controls.target);
          const curDist = _targetDelta.length();
          const nextDist = THREE.MathUtils.damp(curDist, targetDistanceRef.current, 6, delta);
          if (curDist > 0.001) {
            _targetDelta.setLength(nextDist);
            camera.position.copy(controls.target).add(_targetDelta);
          }
          if (Math.abs(nextDist - targetDistanceRef.current) < 0.05) {
            targetDistanceRef.current = null;
          }
        }
      }

      controls.autoRotate = !isSoftwareGl && focusMode === 'core';
      controls.update();

      // Sync Web Audio API 3D HRTF spatial listener, orbital thrusters, comet & flare audio
      if (spatialAudio.isEnabled()) {
        spatialAudio.syncListener(camera);
        spatialAudio.updateSolarFlare(isFlare);
        spatialAudio.updateCometSpatial(cometSystem.group.visible, cometSystem.group.position);
        for (const id of MISSION_ORDER) {
          orbitGroups[id].craft.root.getWorldPosition(_audioCraftPos);
          spatialAudio.updateCraftSpatial(
            id,
            _audioCraftPos,
            allParams[id].velocity,
            id === curActive,
            isFlare
          );
        }
      }

      // Project 3D spacecraft position to 2D DOM label coordinates (zero React state churn)
      for (const id of MISSION_ORDER) {
        const grp = orbitGroups[id];
        const isSelected = id === curActive;
        const labelEl = labelRefs.current[id];
        if (labelEl) {
          grp.craft.root.getWorldPosition(_projVec);
          _projVec.project(camera);
          const behindCamera = _projVec.z > 1;
          if (behindCamera) {
            labelEl.style.opacity = '0';
            labelEl.style.pointerEvents = 'none';
          } else {
            const sx = (_projVec.x * 0.5 + 0.5) * canvasW;
            const sy = (-_projVec.y * 0.5 + 0.5) * canvasH;
            labelEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(14px, -22px)`;
            labelEl.style.opacity = isSelected ? '1' : '0.72';
            labelEl.style.pointerEvents = 'auto';
          }
        }
      }
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(0.1, clock.getDelta());
      const elapsed = clock.getElapsedTime();

      updateSceneAndLabels(delta, elapsed);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      starfield.dispose();
      earth.dispose();
      auxConstellation.dispose();
      asteroidBelt.dispose();
      cometSystem.dispose();
      solarTex.dispose();
      envTexture.dispose();
      for (const d of ringDisposables) d.dispose();
      for (const id of MISSION_ORDER) {
        orbitGroups[id].craft.dispose();
      }
      renderer.dispose();
    };
  }, []);

  const currentParams = paramsByMission[activeMission];

  return (
    <article className="xl:col-span-2 relative rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden flex flex-col justify-between min-h-96">
      {/* Top HUD Overlay */}
      <div className="p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex items-center gap-gutter-sm">
          <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary">
            RENDERED LIVE · 3D ORBITAL ENGINE
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {/* Camera Focus Mode */}
          <div className="inline-flex items-center rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-0.5">
            <button
              type="button"
              onClick={() => setCameraFocus('core')}
              className={`px-2 py-0.5 rounded-sm font-mono text-mono-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                cameraFocus === 'core'
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              Earth
            </button>
            <button
              type="button"
              onClick={() => setCameraFocus('craft')}
              className={`px-2 py-0.5 rounded-sm font-mono text-mono-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                cameraFocus === 'craft'
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              Follow Craft
            </button>
          </div>

          {/* Simulation Time Warp (Live Continuous) */}
          <div className="inline-flex items-center rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-0.5">
            {([1, 3] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setSimSpeed(spd)}
                className={`px-2 py-0.5 rounded-sm font-mono text-mono-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                  simSpeed === spd
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-highest text-light-primary dark:text-dark-primary'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {`${spd}×`}
              </button>
            ))}
          </div>

          {onToggleAudio && (
            <button
              type="button"
              data-audio-toggle="true"
              onClick={onToggleAudio}
              aria-pressed={audioEnabled}
              title={audioEnabled ? 'Mute spatial audio' : 'Enable 3D spatial audio'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded font-mono text-mono-sm border transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer ${
                audioEnabled
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-light-primary dark:border-dark-primary'
                  : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                {audioEnabled ? 'volume_up' : 'volume_off'}
              </span>
              <span>{audioEnabled ? 'Audio On' : 'Audio Off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleZoomStep(0.84)}
            aria-label="Zoom in 3D view"
            className="px-gutter-sm py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-mono text-mono-md transition-colors duration-state-change cursor-pointer"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => handleZoomStep(1.18)}
            aria-label="Zoom out 3D view"
            className="px-gutter-sm py-gutter-xs rounded bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-mono text-mono-md transition-colors duration-state-change cursor-pointer"
          >
            -
          </button>
        </div>
      </div>

      {/* Interactive 3D Canvas Stage */}
      <div className="relative w-full h-96 bg-[#080B0B] overflow-hidden">
        {webglError ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-gutter-sm text-center p-gutter-xl bg-[#0A0E0E]">
            <span className="material-symbols-outlined text-headline-lg text-dark-primary" aria-hidden="true">
              orbit
            </span>
            <p className="font-headline text-title-md text-dark-on-surface">
              3D WebGL Context Unavailable
            </p>
            <p className="font-body text-body-sm text-dark-on-surface-variant max-w-md">
              Hardware acceleration is suspended in this browser environment. Telemetry parameter controls and spectral waveform monitoring remain active.
            </p>
          </div>
        ) : (
          <>
            <div ref={mountRef} className="w-full h-full" />
            {/* Projected Semantic Spacecraft Labels (no backdrop-blur over WebGL) */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {MISSION_ORDER.map((id) => {
                const isSelected = id === activeMission;
                return (
                  <button
                    key={id}
                    ref={(el) => {
                      labelRefs.current[id] = el;
                    }}
                    type="button"
                    onClick={() => onSelectMission(id)}
                    className={`absolute top-0 left-0 px-2 py-0.5 rounded font-mono text-mono-sm whitespace-nowrap transition-opacity duration-state-change cursor-pointer ${
                      isSelected
                        ? 'bg-[#0B0F0E]/90 text-white border border-dark-primary/70'
                        : 'bg-[#0B0F0E]/75 text-dark-on-surface-variant border border-dark-outline-variant/50 hover:text-white'
                    }`}
                  >
                    {id}
                  </button>
                );
              })}
            </div>

            {/* Secondary 2D Earth Ground Track Overlay */}
            <GroundTrackOverlay
              activeMission={activeMission}
              paramsByMission={paramsByMission}
              orbitAnglesRef={orbitAnglesRef}
              solarFlareActive={solarFlareActive}
            />
          </>
        )}
      </div>

      {/* Bottom Telemetry Coordinate Strip */}
      <div className="px-gutter-lg py-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex flex-wrap items-center justify-between gap-gutter-md">
        <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
          {activeMission} · {currentParams.orbit}
        </span>
        <span className="font-mono text-mono-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          INC {currentParams.inclination.toFixed(1)}° · ALT {currentParams.alt} · VEL{' '}
          {currentParams.velocity.toFixed(1)} km/s
        </span>
      </div>
    </article>
  );
}
