export type MissionId = 'Kepler-Array' | 'Helios-4' | 'Europa-Clip';

export type NavSection = 'orbital' | 'params' | 'telemetry' | 'sync-log';

export interface MissionParams {
  orbit: string;
  alt: string;
  inclination: number;
  velocity: number;
  cryo: number;
  gain: number;
  yawTrim: number;
  pitchTrim: number;
  rollTrim: number;
}

export interface MissionMetadata {
  id: MissionId;
  sidebarLabel: string;
  tagCode: string;
  orbitRadius: number;
  speedScale: number;
  accentHex: string;
  solarFluxBase: number;
  arrayEfficiency: number;
  groundStation: string;
  baseRpm: number;
  pointingJitter: string;
  launchIso: string;
  destroyIso: string;
  disposalMethod: string;
  primaryInstrument: string;
  baseDataGb: number;
  collectionRateKbps: number;
  scienceFindings: string[];
}

export type MissionParamMap = Record<MissionId, MissionParams>;

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  mission: MissionId;
  summary: string;
  endpoint: string;
  snapshot: MissionParams;
}

export interface TelemetrySample {
  tick: number;
  label: string;
  snr: number;
  berMicro: number;
  isAnomaly: boolean;
}

