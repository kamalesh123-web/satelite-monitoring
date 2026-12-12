import * as THREE from 'three';
import type { MissionId } from '../types/mission';

const _camForward = new THREE.Vector3();
const _camUp = new THREE.Vector3();

interface CraftAudioChannel {
  panner: PannerNode;
  subOsc: OscillatorNode;
  mainOsc: OscillatorNode;
  humFilter: BiquadFilterNode;
  humGain: GainNode;
  exhaustGain: GainNode;
  exhaustFilter: BiquadFilterNode;
  baseFreq: number;
}

const CRAFT_BASE_FREQ: Record<MissionId, number> = {
  'Kepler-Array': 68,
  'Helios-4': 82,
  'Europa-Clip': 56,
};

function createPinkNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * seconds;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.14;
    b6 = white * 0.115926;
  }
  return buffer;
}

export class SpatialTelemetryAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private craftChannels: Partial<Record<MissionId, CraftAudioChannel>> = {};

  // Solar flare electromagnetic storm channel
  private flareNoiseSrc: AudioBufferSourceNode | null = null;
  private flareBandpass: BiquadFilterNode | null = null;
  private flareLfo: OscillatorNode | null = null;
  private flareGain: GainNode | null = null;
  private flareRumbleOsc: OscillatorNode | null = null;
  private flareRumbleGain: GainNode | null = null;

  // Comet spatial Doppler channel
  private cometPanner: PannerNode | null = null;
  private cometNoiseSrc: AudioBufferSourceNode | null = null;
  private cometOsc: OscillatorNode | null = null;
  private cometFilter: BiquadFilterNode | null = null;
  private cometGain: GainNode | null = null;

  private enabled = false;
  private lastFlareState = false;
  private lastImpulseAt = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getContextState(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  // Synchronous gesture-safe unlock & toggle
  public setEnabled(next: boolean, playConfirmation = true): boolean {
    if (next) {
      if (!this.ctx) {
        this.initGraph();
      }
      if (!this.ctx) return false;

      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }

      this.enabled = true;
      const now = this.ctx.currentTime;
      if (this.masterGain) {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.75, now, 0.06);
      }
      if (playConfirmation) {
        this.playLockChime(true);
      }
      return true;
    }

    this.enabled = false;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0, now, 0.06);
    }
    return false;
  }

  private initGraph() {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, ctx.currentTime);
    compressor.knee.setValueAtTime(10, ctx.currentTime);
    compressor.ratio.setValueAtTime(4, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0, ctx.currentTime);

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.compressor = compressor;
    this.masterGain = masterGain;
    this.noiseBuffer = createPinkNoiseBuffer(ctx, 3);

    // 1. Initialize 3D spatialized thruster channels per tracked spacecraft
    // Use 'equalpower' panning + refDistance 12 so camera at ~15 units hears full clear spatial stereo
    (['Kepler-Array', 'Helios-4', 'Europa-Clip'] as MissionId[]).forEach((id) => {
      const panner = ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = 12;
      panner.maxDistance = 80;
      panner.rolloffFactor = 0.45;
      panner.connect(compressor);

      const baseFreq = CRAFT_BASE_FREQ[id];
      const subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(baseFreq, ctx.currentTime);

      const mainOsc = ctx.createOscillator();
      mainOsc.type = 'sawtooth';
      mainOsc.frequency.setValueAtTime(baseFreq * 1.5, ctx.currentTime);

      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.setValueAtTime(280, ctx.currentTime);
      humFilter.Q.setValueAtTime(2.5, ctx.currentTime);

      const humGain = ctx.createGain();
      humGain.gain.setValueAtTime(0.12, ctx.currentTime);

      subOsc.connect(humFilter);
      mainOsc.connect(humFilter);
      humFilter.connect(humGain);
      humGain.connect(panner);

      // Filtered ion exhaust plasma hiss
      const exhaustSrc = ctx.createBufferSource();
      exhaustSrc.buffer = this.noiseBuffer;
      exhaustSrc.loop = true;

      const exhaustFilter = ctx.createBiquadFilter();
      exhaustFilter.type = 'bandpass';
      exhaustFilter.frequency.setValueAtTime(740, ctx.currentTime);
      exhaustFilter.Q.setValueAtTime(1.2, ctx.currentTime);

      const exhaustGain = ctx.createGain();
      exhaustGain.gain.setValueAtTime(0.06, ctx.currentTime);

      exhaustSrc.connect(exhaustFilter);
      exhaustFilter.connect(exhaustGain);
      exhaustGain.connect(panner);

      subOsc.start();
      mainOsc.start();
      exhaustSrc.start(0, Math.random() * 1.5);

      this.craftChannels[id] = {
        panner,
        subOsc,
        mainOsc,
        humFilter,
        humGain,
        exhaustGain,
        exhaustFilter,
        baseFreq,
      };
    });

    // 2. Initialize Solar Flare Electromagnetic Storm Channel
    const flareSrc = ctx.createBufferSource();
    flareSrc.buffer = this.noiseBuffer;
    flareSrc.loop = true;

    const flareBp = ctx.createBiquadFilter();
    flareBp.type = 'bandpass';
    flareBp.frequency.setValueAtTime(980, ctx.currentTime);
    flareBp.Q.setValueAtTime(2.6, ctx.currentTime);

    const flareLfo = ctx.createOscillator();
    flareLfo.type = 'sine';
    flareLfo.frequency.setValueAtTime(2.8, ctx.currentTime);
    const flareLfoGain = ctx.createGain();
    flareLfoGain.gain.setValueAtTime(480, ctx.currentTime);
    flareLfo.connect(flareLfoGain);
    flareLfoGain.connect(flareBp.frequency);

    const flareGain = ctx.createGain();
    flareGain.gain.setValueAtTime(0.0, ctx.currentTime);

    flareSrc.connect(flareBp);
    flareBp.connect(flareGain);
    flareGain.connect(compressor);

    const flareRumbleOsc = ctx.createOscillator();
    flareRumbleOsc.type = 'sawtooth';
    flareRumbleOsc.frequency.setValueAtTime(52, ctx.currentTime);
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(140, ctx.currentTime);
    const flareRumbleGain = ctx.createGain();
    flareRumbleGain.gain.setValueAtTime(0.0, ctx.currentTime);

    flareRumbleOsc.connect(rumbleFilter);
    rumbleFilter.connect(flareRumbleGain);
    flareRumbleGain.connect(compressor);

    flareSrc.start();
    flareLfo.start();
    flareRumbleOsc.start();

    this.flareNoiseSrc = flareSrc;
    this.flareBandpass = flareBp;
    this.flareLfo = flareLfo;
    this.flareGain = flareGain;
    this.flareRumbleOsc = flareRumbleOsc;
    this.flareRumbleGain = flareRumbleGain;

    // 3. Initialize Spatial Comet Flyby Channel
    const cometPanner = ctx.createPanner();
    cometPanner.panningModel = 'equalpower';
    cometPanner.distanceModel = 'inverse';
    cometPanner.refDistance = 12;
    cometPanner.maxDistance = 80;
    cometPanner.rolloffFactor = 0.5;
    cometPanner.connect(compressor);

    const cometSrc = ctx.createBufferSource();
    cometSrc.buffer = this.noiseBuffer;
    cometSrc.loop = true;

    const cometOsc = ctx.createOscillator();
    cometOsc.type = 'sine';
    cometOsc.frequency.setValueAtTime(640, ctx.currentTime);

    const cometOscGain = ctx.createGain();
    cometOscGain.gain.setValueAtTime(0.18, ctx.currentTime);

    const cometFilter = ctx.createBiquadFilter();
    cometFilter.type = 'bandpass';
    cometFilter.frequency.setValueAtTime(1450, ctx.currentTime);
    cometFilter.Q.setValueAtTime(3.2, ctx.currentTime);

    const cometGain = ctx.createGain();
    cometGain.gain.setValueAtTime(0.0, ctx.currentTime);

    cometSrc.connect(cometFilter);
    cometOsc.connect(cometOscGain);
    cometOscGain.connect(cometGain);
    cometFilter.connect(cometGain);
    cometGain.connect(cometPanner);
    cometSrc.start();
    cometOsc.start();

    this.cometPanner = cometPanner;
    this.cometNoiseSrc = cometSrc;
    this.cometOsc = cometOsc;
    this.cometFilter = cometFilter;
    this.cometGain = cometGain;
  }

  public syncListener(camera: THREE.Camera) {
    if (!this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;

    _camForward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    if (listener.positionX) {
      listener.positionX.setValueAtTime(camera.position.x, now);
      listener.positionY.setValueAtTime(camera.position.y, now);
      listener.positionZ.setValueAtTime(camera.position.z, now);
      listener.forwardX.setValueAtTime(_camForward.x, now);
      listener.forwardY.setValueAtTime(_camForward.y, now);
      listener.forwardZ.setValueAtTime(_camForward.z, now);
      listener.upX.setValueAtTime(_camUp.x, now);
      listener.upY.setValueAtTime(_camUp.y, now);
      listener.upZ.setValueAtTime(_camUp.z, now);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(camera.position.x, camera.position.y, camera.position.z);
      listener.setOrientation(
        _camForward.x,
        _camForward.y,
        _camForward.z,
        _camUp.x,
        _camUp.y,
        _camUp.z
      );
    }
  }

  public updateCraftSpatial(
    id: MissionId,
    worldPos: THREE.Vector3,
    velocity: number,
    isActive: boolean,
    isFlare: boolean
  ) {
    const ch = this.craftChannels[id];
    if (!ch || !this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;

    if (ch.panner.positionX) {
      ch.panner.positionX.setValueAtTime(worldPos.x, now);
      ch.panner.positionY.setValueAtTime(worldPos.y, now);
      ch.panner.positionZ.setValueAtTime(worldPos.z, now);
    } else {
      ch.panner.setPosition(worldPos.x, worldPos.y, worldPos.z);
    }

    const velRatio = THREE.MathUtils.clamp((velocity - 0.4) / 2.6, 0, 1);
    const freqShift = 0.85 + velRatio * 0.55;
    ch.subOsc.frequency.setTargetAtTime(ch.baseFreq * freqShift, now, 0.08);
    ch.mainOsc.frequency.setTargetAtTime(ch.baseFreq * 1.5 * freqShift, now, 0.08);
    ch.humFilter.frequency.setTargetAtTime(200 + velRatio * 380, now, 0.1);
    ch.exhaustFilter.frequency.setTargetAtTime(540 + velRatio * 800, now, 0.1);

    const activeScale = isActive ? 1.0 : 0.25;
    const flareJitter = isFlare ? 0.78 + Math.random() * 0.44 : 1.0;
    ch.humGain.gain.setTargetAtTime((0.11 + velRatio * 0.1) * activeScale * flareJitter, now, 0.08);
    ch.exhaustGain.gain.setTargetAtTime((0.05 + velRatio * 0.09) * activeScale, now, 0.08);
  }

  public updateCometSpatial(visible: boolean, worldPos: THREE.Vector3) {
    if (
      !this.ctx ||
      !this.enabled ||
      !this.cometPanner ||
      !this.cometGain ||
      !this.cometFilter ||
      !this.cometOsc
    ) {
      return;
    }
    const now = this.ctx.currentTime;

    if (!visible) {
      this.cometGain.gain.setTargetAtTime(0.0, now, 0.15);
      return;
    }

    if (this.cometPanner.positionX) {
      this.cometPanner.positionX.setValueAtTime(worldPos.x, now);
      this.cometPanner.positionY.setValueAtTime(worldPos.y, now);
      this.cometPanner.positionZ.setValueAtTime(worldPos.z, now);
    } else {
      this.cometPanner.setPosition(worldPos.x, worldPos.y, worldPos.z);
    }

    const dist = Math.max(5, worldPos.length());
    const proximity = THREE.MathUtils.clamp(1.3 - dist / 18, 0.15, 1.0);
    this.cometFilter.frequency.setTargetAtTime(950 + proximity * 1450, now, 0.08);
    this.cometOsc.frequency.setTargetAtTime(480 + proximity * 440, now, 0.08);
    this.cometGain.gain.setTargetAtTime(0.24 * proximity, now, 0.1);
  }

  public updateSolarFlare(active: boolean) {
    if (!this.ctx || !this.enabled || !this.flareGain || !this.flareRumbleGain) return;
    const now = this.ctx.currentTime;

    if (active !== this.lastFlareState) {
      this.lastFlareState = active;
      if (active) {
        this.playAnomalyAlert();
      } else {
        this.playLockChime(true);
      }
    }

    if (active) {
      this.flareGain.gain.setTargetAtTime(0.18, now, 0.2);
      this.flareRumbleGain.gain.setTargetAtTime(0.15, now, 0.25);
    } else {
      this.flareGain.gain.setTargetAtTime(0.0, now, 0.25);
      this.flareRumbleGain.gain.setTargetAtTime(0.0, now, 0.25);
    }
  }

  public playThrusterImpulse(missionId: MissionId, intensity = 0.7) {
    if (!this.ctx || !this.enabled || !this.noiseBuffer) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const nowMs = performance.now();
    if (nowMs - this.lastImpulseAt < 90) return;
    this.lastImpulseAt = nowMs;

    const ch = this.craftChannels[missionId];
    const dest = ch ? ch.panner : this.compressor;
    if (!dest) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.22);
    filter.Q.setValueAtTime(1.5, now);

    const env = this.ctx.createGain();
    const peak = THREE.MathUtils.clamp(intensity, 0.25, 1.0) * 0.42;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.24);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);

    src.start(now, Math.random() * 1.2);
    src.stop(now + 0.25);
  }

  public playTelemetryAnomalyPing(missionId: MissionId, isAnomaly: boolean, snr: number) {
    if (!this.ctx || !this.enabled) return;
    const ch = this.craftChannels[missionId];
    const dest = ch ? ch.panner : this.compressor;
    if (!dest) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    if (isAnomaly || snr < 34) {
      osc.type = 'sawtooth';
      const f0 = 980 + (Math.random() - 0.5) * 320;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.54, now + 0.12);
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.18, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0005, now + 0.14);
      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + 0.15);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      env.gain.setValueAtTime(0.0005, now);
      env.gain.linearRampToValueAtTime(0.045, now + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0004, now + 0.08);
      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + 0.09);
    }
  }

  private playAnomalyAlert() {
    if (!this.ctx || !this.enabled || !this.compressor) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(780, now);
    osc.frequency.setValueAtTime(540, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.38);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, now);

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.4);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  private playLockChime(ascending: boolean) {
    if (!this.ctx || !this.enabled || !this.compressor) return;
    const now = this.ctx.currentTime;
    const notes = ascending ? [523.25, 783.99] : [659.25, 440];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.compressor) return;
      const t = now + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.16, t + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0005, t + 0.22);

      osc.connect(env);
      env.connect(this.compressor);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public dispose() {
    if (!this.ctx) return;
    try {
      this.flareNoiseSrc?.stop();
      this.flareLfo?.stop();
      this.flareRumbleOsc?.stop();
      this.cometNoiseSrc?.stop();
      this.cometOsc?.stop();
      Object.values(this.craftChannels).forEach((ch) => {
        if (!ch) return;
        ch.subOsc.stop();
        ch.mainOsc.stop();
      });
    } catch {
      // Already stopped
    }
    this.ctx.close().catch(() => {});
    this.ctx = null;
    this.craftChannels = {};
  }
}

export const spatialAudio = new SpatialTelemetryAudioEngine();
