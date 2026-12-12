import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { useEffect, useRef, useState } from 'react';
import { spatialAudio } from './audio/spatialTelemetryAudio';
import {
  LiveTelemetryExpandedView,
  MissionParamsExpandedView,
  SyncLogView,
} from './components/ExpandedViews';
import { MissionLifecyclePanel } from './components/MissionLifecyclePanel';
import { MissionParamsPanel } from './components/MissionParamsPanel';
import { OrbitalViewport3D } from './components/OrbitalViewport3D';
import { TelemetryCards } from './components/TelemetryCards';
import { TelemetryWaveform } from './components/TelemetryWaveform';
import { auth, googleProvider } from './firebase';
import {
  clearSyncLogsInFirestore,
  commitMissionAndLogToFirestore,
  ensureUserProfile,
  subscribeUserMissions,
  subscribeUserSyncLogs,
} from './services/firestoreSync';
import {
  cloneDefaults,
  loadMissionParams,
  loadSyncLog,
  MISSION_DEFAULTS,
  MISSION_META,
  MISSION_ORDER,
  saveMissionParams,
  saveSyncLog,
} from './data/missions';
import type {
  MissionId,
  MissionParamMap,
  MissionParams,
  NavSection,
  SyncLogEntry,
  TelemetrySample,
} from './types/mission';

function computeTelemetrySample(
  tick: number,
  gain: number,
  isFlare: boolean
): TelemetrySample {
  const carrierWave = Math.sin(tick * 0.42) * 0.38 + Math.cos(tick * 0.91) * 0.18;
  const flareDrop = isFlare ? -6.4 + Math.sin(tick * 2.1) * 1.9 : 0;
  const snr = Number(Math.max(22, gain + carrierWave + flareDrop).toFixed(2));
  // Physical inverse relation between SNR and Bit Error Rate (in units of 1e-6)
  const rawBer = 2.1 * Math.exp((41.2 - snr) * 0.24) + (isFlare ? 6.5 + Math.abs(Math.sin(tick * 1.7)) * 5.2 : 0);
  const berMicro = Number(Math.min(60, Math.max(0.25, rawBer)).toFixed(2));
  return {
    tick,
    label: `T+${String(tick).padStart(3, '0')}`,
    snr,
    berMicro,
    isAnomaly: isFlare,
  };
}

function buildInitialTelemetryHistory(gain: number): TelemetrySample[] {
  const samples: TelemetrySample[] = [];
  for (let i = 1; i <= 50; i++) {
    samples.push(computeTelemetrySample(i, gain, false));
  }
  return samples;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: string }> = [
  { id: 'orbital', label: '3D Orbital View', icon: 'deployed_code' },
  { id: 'params', label: 'Mission Params', icon: 'tune' },
  { id: 'telemetry', label: 'Live Telemetry', icon: 'sensors' },
  { id: 'sync-log', label: 'DB Sync Log', icon: 'database' },
];

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('orbital');
  const [activeMission, setActiveMission] = useState<MissionId>('Kepler-Array');
  const [paramsByMission, setParamsByMission] = useState<MissionParamMap>(() =>
    loadMissionParams()
  );
  const [syncLog, setSyncLog] = useState<SyncLogEntry[]>(() => loadSyncLog());
  const [syncStatus, setSyncStatus] = useState<string>('Connecting to backend...');
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [liveTick, setLiveTick] = useState<number>(0);
  const [wavePaused, setWavePaused] = useState<boolean>(false);
  const [isDark, setIsDark] = useState<boolean>(true);
  const [flareSecondsLeft, setFlareSecondsLeft] = useState<number>(0);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>(() =>
    buildInitialTelemetryHistory(loadMissionParams()['Kepler-Array'].gain)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [sessionSeconds, setSessionSeconds] = useState<number>(0);
  const [dbMode, setDbMode] = useState<'firestore' | 'postgresql' | 'local-file' | 'offline'>('local-file');
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);
  const knownCloudMissionIdsRef = useRef<Set<MissionId>>(new Set());

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  const solarFlareActive = flareSecondsLeft > 0;
  const currentParams = paramsByMission[activeMission];

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady) return;

    if (firebaseUser) {
      let active = true;
      let unsubMissions: (() => void) | undefined;
      let unsubLogs: (() => void) | undefined;

      setSyncStatus('Connecting to Cloud Firestore...');
      ensureUserProfile(firebaseUser)
        .then(() => {
          if (!active) return;
          setDbMode('firestore');
          setSyncStatus(`Connected · Firestore (${firebaseUser.displayName || 'Operator'})`);

          unsubMissions = subscribeUserMissions(
            firebaseUser.uid,
            (cloudMissions, ids) => {
              knownCloudMissionIdsRef.current = ids;
              if (ids.size === 0) return;
              setParamsByMission((prev) => {
                const merged = { ...cloneDefaults(), ...prev };
                for (const id of MISSION_ORDER) {
                  if (cloudMissions[id]) {
                    merged[id] = cloudMissions[id]!;
                  }
                }
                saveMissionParams(merged);
                return merged;
              });
            },
            (err) => {
              setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
            }
          );

          unsubLogs = subscribeUserSyncLogs(
            firebaseUser.uid,
            (entries) => {
              if (entries.length > 0) {
                setSyncLog(entries);
                saveSyncLog(entries);
              }
            },
            (err) => {
              setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
            }
          );
        })
        .catch((err) => {
          if (!active) return;
          setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
        });

      return () => {
        active = false;
        unsubMissions?.();
        unsubLogs?.();
      };
    }

    let active = true;
    fetch('/api/v1/missions')
      .then(async (res) => {
        if (!res.ok) throw new Error('Backend fetch failed');
        return (await res.json()) as {
          missions: MissionParamMap;
          syncLog: SyncLogEntry[];
          storageMode: 'postgresql' | 'local-file';
        };
      })
      .then((data) => {
        if (!active) return;
        setParamsByMission(data.missions);
        saveMissionParams(data.missions);
        setSyncLog(data.syncLog);
        saveSyncLog(data.syncLog);
        setDbMode(data.storageMode);
        setTelemetryHistory(buildInitialTelemetryHistory(data.missions[activeMission].gain));
        setSyncStatus(
          data.storageMode === 'postgresql'
            ? 'Connected · PostgreSQL Ready'
            : 'Connected · Server Local Store'
        );
      })
      .catch(() => {
        if (!active) return;
        setDbMode('offline');
        setSyncStatus('Offline · Browser Cache Active');
      });
    return () => {
      active = false;
    };
  }, [authReady, firebaseUser]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveTick((prev) => prev + 1);
    }, 1200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const clockTimer = window.setInterval(() => {
      setNowMs(Date.now());
      setSessionSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(clockTimer);
  }, []);

  const telemetryAudioCfgRef = useRef({
    activeMission,
    gain: currentParams.gain,
    solarFlareActive,
    audioEnabled,
  });
  telemetryAudioCfgRef.current = {
    activeMission,
    gain: currentParams.gain,
    solarFlareActive,
    audioEnabled,
  };

  useEffect(() => {
    if (liveTick === 0) return;
    setTelemetryHistory((prev) => {
      const cfg = telemetryAudioCfgRef.current;
      const nextTick = (prev[prev.length - 1]?.tick ?? 50) + 1;
      const sample = computeTelemetrySample(nextTick, cfg.gain, cfg.solarFlareActive);
      if (cfg.audioEnabled) {
        spatialAudio.playTelemetryAnomalyPing(cfg.activeMission, sample.isAnomaly, sample.snr);
      }
      return [...prev.slice(-49), sample];
    });
  }, [liveTick]);

  useEffect(() => {
    if (audioEnabled) {
      spatialAudio.updateSolarFlare(solarFlareActive);
    }
  }, [solarFlareActive, audioEnabled]);

  useEffect(() => {
    if (flareSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setFlareSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [flareSecondsLeft]);

  const userMutedRef = useRef<boolean>(false);

  useEffect(() => {
    const unlockOnGesture = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-audio-toggle]')) return;
      if (userMutedRef.current || spatialAudio.isEnabled()) return;
      const active = spatialAudio.setEnabled(true, false);
      if (active) {
        setAudioEnabled(true);
        spatialAudio.updateSolarFlare(telemetryAudioCfgRef.current.solarFlareActive);
      }
      window.removeEventListener('pointerdown', unlockOnGesture, true);
      window.removeEventListener('keydown', unlockOnGesture, true);
    };
    window.addEventListener('pointerdown', unlockOnGesture, true);
    window.addEventListener('keydown', unlockOnGesture, true);
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture, true);
      window.removeEventListener('keydown', unlockOnGesture, true);
    };
  }, []);

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    userMutedRef.current = !next;
    const result = spatialAudio.setEnabled(next, true);
    setAudioEnabled(result);
    if (result) {
      spatialAudio.updateSolarFlare(solarFlareActive);
    }
  };

  const handleToggleSolarFlare = () => {
    if (solarFlareActive) {
      setFlareSecondsLeft(0);
      setSyncStatus('Solar flare cleared · Telemetry nominal');
    } else {
      setFlareSecondsLeft(10);
      setSyncStatus('▲ Solar Flare Event active (10s)');
    }
  };

  const handleSelectMission = (id: MissionId) => {
    setActiveMission(id);
    setTelemetryHistory(buildInitialTelemetryHistory(paramsByMission[id].gain));
    setSyncStatus(`Active target: ${id}`);
    if (audioEnabled) {
      spatialAudio.playThrusterImpulse(id, 0.45);
    }
  };

  const handleUpdateParam = (
    key: 'inclination' | 'velocity' | 'cryo' | 'gain' | 'yawTrim' | 'pitchTrim' | 'rollTrim',
    value: number
  ) => {
    setParamsByMission((prev) => ({
      ...prev,
      [activeMission]: {
        ...prev[activeMission],
        [key]: value,
      },
    }));
    setSyncStatus('Unsaved parameter delta');
    if (
      audioEnabled &&
      (key === 'velocity' || key === 'inclination' || key === 'yawTrim' || key === 'pitchTrim' || key === 'rollTrim')
    ) {
      spatialAudio.playThrusterImpulse(activeMission, key === 'velocity' ? 0.85 : 0.5);
    }
  };

  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setSyncStatus('Signed in · Cloud Firestore synced');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      setSyncStatus(`Auth notice: ${msg.slice(0, 60)}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOutGoogle = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      knownCloudMissionIdsRef.current = new Set();
      setSyncStatus('Signed out · Local storage active');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCommitParameters = async () => {
    const snap = paramsByMission[activeMission];
    saveMissionParams(paramsByMission);
    setSyncStatus(`Syncing ${activeMission}...`);

    const now = new Date();
    const timeLabel = now.toISOString().slice(11, 19) + ' UTC';
    const localEntry: SyncLogEntry = {
      id: `${Date.now()}-${activeMission}`,
      timestamp: timeLabel,
      mission: activeMission,
      summary: `INC ${snap.inclination.toFixed(1)}° · VEL ${snap.velocity.toFixed(
        1
      )} km/s · CRYO ${snap.cryo.toFixed(1)} K · GAIN ${snap.gain.toFixed(1)} dBi`,
      endpoint: firebaseUser ? 'Cloud Firestore -> Synced' : 'Local Fallback -> Saved',
      snapshot: { ...snap },
    };

    if (firebaseUser) {
      try {
        await commitMissionAndLogToFirestore(
          firebaseUser.uid,
          activeMission,
          snap,
          localEntry,
          knownCloudMissionIdsRef.current
        );
        knownCloudMissionIdsRef.current.add(activeMission);
        setDbMode('firestore');
        setSyncStatus(`Firestore -> ${activeMission} Committed`);
      } catch (err) {
        setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
      }
      return;
    }

    try {
      const res = await fetch(`/api/v1/missions/${encodeURIComponent(activeMission)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snap),
      });
      if (!res.ok) throw new Error('Commit failed');
      const data = (await res.json()) as {
        mission: MissionParams;
        entry: SyncLogEntry;
        storageMode: 'postgresql' | 'local-file';
      };
      setDbMode(data.storageMode);
      const nextLog = [data.entry, ...syncLog].slice(0, 50);
      setSyncLog(nextLog);
      saveSyncLog(nextLog);
      setSyncStatus(
        `PATCH /api/v1/missions/${activeMission} -> ${
          data.storageMode === 'postgresql' ? 'PostgreSQL OK' : '200 OK'
        }`
      );
    } catch {
      const nextLog = [localEntry, ...syncLog].slice(0, 50);
      setSyncLog(nextLog);
      saveSyncLog(nextLog);
      setDbMode('offline');
      setSyncStatus(`Saved offline (backend unreachable)`);
    }
  };

  const handleResetMissionDefaults = () => {
    setParamsByMission((prev) => ({
      ...prev,
      [activeMission]: { ...MISSION_DEFAULTS[activeMission] },
    }));
    setSyncStatus(`Restored ${activeMission} baseline (unsaved)`);
  };

  const handleRestoreSnapshot = async (mission: MissionId, snapshot: MissionParams) => {
    const updated: MissionParamMap = {
      ...paramsByMission,
      [mission]: { ...snapshot },
    };
    setParamsByMission(updated);
    saveMissionParams(updated);
    setActiveMission(mission);
    setActiveNav('orbital');

    if (firebaseUser) {
      const restoreEntry: SyncLogEntry = {
        id: `${Date.now()}-${mission}-restore`,
        timestamp: new Date().toISOString().slice(11, 19) + ' UTC',
        mission,
        summary: `Restored · INC ${snapshot.inclination.toFixed(1)}° · VEL ${snapshot.velocity.toFixed(
          1
        )} km/s`,
        endpoint: 'Cloud Firestore -> Restored',
        snapshot: { ...snapshot },
      };
      try {
        await commitMissionAndLogToFirestore(
          firebaseUser.uid,
          mission,
          snapshot,
          restoreEntry,
          knownCloudMissionIdsRef.current
        );
        knownCloudMissionIdsRef.current.add(mission);
        setSyncStatus(`Restored ${mission} in Cloud Firestore`);
      } catch (err) {
        setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
      }
      return;
    }

    try {
      const res = await fetch(`/api/v1/missions/${encodeURIComponent(mission)}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot),
      });
      if (!res.ok) throw new Error('Restore failed');
      const data = (await res.json()) as {
        entry: SyncLogEntry;
        storageMode: 'postgresql' | 'local-file';
      };
      setDbMode(data.storageMode);
      const nextLog = [data.entry, ...syncLog].slice(0, 50);
      setSyncLog(nextLog);
      saveSyncLog(nextLog);
      setSyncStatus(`Restored ${mission} in ${data.storageMode === 'postgresql' ? 'PostgreSQL' : 'Backend'}`);
    } catch {
      setSyncStatus(`Restored snapshot for ${mission} (offline)`);
    }
  };

  const handleClearLog = async () => {
    const previousIds = syncLog.map((e) => e.id);
    setSyncLog([]);
    saveSyncLog([]);
    if (firebaseUser) {
      try {
        await clearSyncLogsInFirestore(firebaseUser.uid, previousIds);
        setSyncStatus('Cleared Cloud Firestore sync log');
      } catch (err) {
        setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
      }
      return;
    }
    try {
      await fetch('/api/v1/sync-log', { method: 'DELETE' });
      setSyncStatus(`Cleared ${dbMode === 'postgresql' ? 'PostgreSQL' : 'Backend'} sync log`);
    } catch {
      setSyncStatus('Sync log cleared locally');
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[248px_1fr] bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      {/* Persistent Left Sidebar */}
      <aside className="lg:min-h-screen bg-light-surface-container-low dark:bg-dark-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col justify-between gap-gutter-xl">
        <div className="flex flex-col gap-gutter-xl">
          {/* Brand Header */}
          <div className="flex items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-md">
              <div className="w-10 h-10 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  orbit
                </span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                  kamx
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Deep-Space 3D
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 rounded flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant transition-colors duration-state-change cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Mission telemetry sections" className="flex flex-col gap-gutter-xs">
            {NAV_ITEMS.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`w-full flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded text-left transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high border border-transparent'
                  }`}
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="font-label text-label-lg">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Mission Selector */}
          <div className="flex flex-col gap-gutter-sm pt-gutter-lg border-t border-light-outline-variant dark:border-dark-outline-variant">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Select Spacecraft
            </span>
            <div className="flex flex-col gap-gutter-xs">
              {MISSION_ORDER.map((id) => {
                const meta = MISSION_META[id];
                const isSelected = activeMission === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectMission(id)}
                    className={`flex items-center justify-between px-gutter-md py-gutter-xs rounded text-left transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-light-surface-variant dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                    }`}
                  >
                    <span className="font-body text-body-sm">{meta.sidebarLabel}</span>
                    <span
                      className={`font-mono text-mono-md ${
                        isSelected ? 'text-light-primary dark:text-dark-primary' : ''
                      }`}
                    >
                      {meta.tagCode}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Firebase Cloud Auth + System Stack Status Footer */}
        <div className="flex flex-col gap-gutter-md">
          <div className="p-gutter-md rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Cloud Sync
              </span>
              <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary">
                {firebaseUser ? 'Firestore' : 'Guest'}
              </span>
            </div>
            {firebaseUser ? (
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {firebaseUser.displayName || firebaseUser.email}
                </span>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignOutGoogle}
                  className="w-full px-gutter-md py-gutter-xs rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface hover:opacity-90 font-label text-label-md transition-opacity duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!authReady || authBusy}
                onClick={handleSignInGoogle}
                className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:opacity-90 font-label text-label-md transition-opacity duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  cloud_sync
                </span>
                <span>{authBusy ? 'Signing In...' : 'Sign in with Google'}</span>
              </button>
            )}
          </div>

          <div className="p-gutter-md rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-center justify-between gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Telemetry Stream
              </span>
              <span
                className={`inline-flex items-center px-gutter-sm py-gutter-xs rounded-full font-label text-label-md ${
                  solarFlareActive
                    ? 'bg-warning-container text-on-warning-container'
                    : 'bg-success-container text-on-success-container'
                }`}
              >
                {solarFlareActive ? `Flare (${flareSecondsLeft}s)` : 'Nominal'}
              </span>
            </div>
            <span className="font-mono text-mono-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {solarFlareActive ? 'EM Interference · High Noise' : '60 fps 3D · 24.6 GHz'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main 3D Workspace */}
      <main className="min-h-screen p-page-margin flex flex-col gap-gutter-xl">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Mission Parameters &amp; 3D Telemetry
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Interactive 3D orbital alignment, attitude parameters, and real-time spacecraft downlink.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-md">
            <button
              type="button"
              onClick={handleToggleSolarFlare}
              aria-pressed={solarFlareActive}
              className={`inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded font-label text-label-lg border transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer ${
                solarFlareActive
                  ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border-light-error dark:border-dark-error'
                  : 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-secondary dark:text-dark-secondary border-light-secondary/40 dark:border-dark-secondary/40 hover:bg-warning-container/40 dark:hover:bg-dark-secondary-container/25'
              }`}
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                {solarFlareActive ? 'warning' : 'solar_power'}
              </span>
              <span className="tabular-nums">
                {solarFlareActive ? `Solar Flare (${flareSecondsLeft}s)` : 'Solar Flare Event'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeNav !== 'orbital') setActiveNav('orbital');
                setResetSignal((n) => n + 1);
              }}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high font-label text-label-lg transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                3d_rotation
              </span>
              <span>Reset 3D View</span>
            </button>

            <button
              type="button"
              onClick={handleCommitParameters}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:opacity-90 font-label text-label-lg transition-opacity duration-state-change whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                save
              </span>
              <span>Commit Parameters</span>
            </button>
          </div>
        </header>

        {activeNav === 'orbital' && (
          <>
            {/* Hero Grid: 3D Singularity & Orbital Viewport (2 cols) + Mission Parameters Panel (1 col) */}
            <section
              aria-label="3D Orbital Simulation and Mission Parameters"
              className="grid grid-cols-1 xl:grid-cols-3 gap-gutter-lg items-stretch"
            >
              <OrbitalViewport3D
                activeMission={activeMission}
                paramsByMission={paramsByMission}
                resetSignal={resetSignal}
                solarFlareActive={solarFlareActive}
                audioEnabled={audioEnabled}
                onToggleAudio={handleToggleAudio}
                onSelectMission={handleSelectMission}
              />

              <MissionParamsPanel
                activeMission={activeMission}
                params={currentParams}
                syncStatus={syncStatus}
                onUpdateParam={handleUpdateParam}
              />
            </section>

            {/* Live 4-Channel Telemetry Strip */}
            <TelemetryCards
              activeMission={activeMission}
              params={currentParams}
              liveTick={liveTick}
              solarFlareActive={solarFlareActive}
            />

            {/* Separate Columns: Launch Time, Destruction/EOL ETA, Real-Time Collected Info */}
            <MissionLifecyclePanel
              activeMission={activeMission}
              paramsByMission={paramsByMission}
              nowMs={nowMs}
              sessionSeconds={sessionSeconds}
              solarFlareActive={solarFlareActive}
              onSelectMission={handleSelectMission}
            />

            {/* Live Telemetry Waveform Chart */}
            <TelemetryWaveform params={currentParams} solarFlareActive={solarFlareActive} />
          </>
        )}

        {activeNav === 'params' && (
          <MissionParamsExpandedView
            activeMission={activeMission}
            paramsByMission={paramsByMission}
            onSelectMission={handleSelectMission}
            onUpdateParam={handleUpdateParam}
            onResetMissionDefaults={handleResetMissionDefaults}
            onCommit={handleCommitParameters}
          />
        )}

        {activeNav === 'telemetry' && (
          <LiveTelemetryExpandedView
            activeMission={activeMission}
            params={currentParams}
            liveTick={liveTick}
            isPaused={wavePaused}
            solarFlareActive={solarFlareActive}
            telemetryHistory={telemetryHistory}
            onTogglePause={() => setWavePaused((p) => !p)}
          />
        )}

        {activeNav === 'sync-log' && (
          <SyncLogView
            entries={syncLog}
            onRestoreSnapshot={handleRestoreSnapshot}
            onClearLog={handleClearLog}
          />
        )}
      </main>
    </div>
  );
}
