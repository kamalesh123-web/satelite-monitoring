import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { MISSION_ORDER } from '../data/missions';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { MissionId, MissionParams, SyncLogEntry } from '../types/mission';

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeParams(params: MissionParams): MissionParams {
  return {
    orbit: (params.orbit || 'Sun-Earth L2').slice(0, 64),
    alt: (params.alt || '1,500,000 km').slice(0, 32),
    inclination: Number(clampNum(params.inclination, 0, 90).toFixed(2)),
    velocity: Number(clampNum(params.velocity, 0.4, 3.0).toFixed(2)),
    cryo: Number(clampNum(params.cryo, 1.8, 6.0).toFixed(2)),
    gain: Number(clampNum(params.gain, 32, 48).toFixed(2)),
    yawTrim: Number(clampNum(params.yawTrim, -15, 15).toFixed(2)),
    pitchTrim: Number(clampNum(params.pitchTrim, -15, 15).toFixed(2)),
    rollTrim: Number(clampNum(params.rollTrim, -15, 15).toFixed(2)),
  };
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Mission Operator').slice(0, 120);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.displayName !== displayName) {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserMissions(
  uid: string,
  onUpdate: (missions: Partial<Record<MissionId, MissionParams>>, docIds: Set<MissionId>) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/missions`;
  const q = query(collection(db, 'users', uid, 'missions'), where('ownerId', '==', uid), limit(10));

  return onSnapshot(
    q,
    (snap) => {
      const next: Partial<Record<MissionId, MissionParams>> = {};
      const ids = new Set<MissionId>();
      snap.forEach((docSnap) => {
        const id = docSnap.id as MissionId;
        if (!MISSION_ORDER.includes(id)) return;
        const d = docSnap.data();
        ids.add(id);
        next[id] = sanitizeParams({
          orbit: String(d.orbit ?? ''),
          alt: String(d.alt ?? ''),
          inclination: Number(d.inclination ?? 0),
          velocity: Number(d.velocity ?? 1),
          cryo: Number(d.cryo ?? 3),
          gain: Number(d.gain ?? 40),
          yawTrim: Number(d.yawTrim ?? 0),
          pitchTrim: Number(d.pitchTrim ?? 0),
          rollTrim: Number(d.rollTrim ?? 0),
        });
      });
      onUpdate(next, ids);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeUserSyncLogs(
  uid: string,
  onUpdate: (entries: SyncLogEntry[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/syncLogs`;
  const q = query(collection(db, 'users', uid, 'syncLogs'), where('ownerId', '==', uid), limit(30));

  return onSnapshot(
    q,
    (snap) => {
      const items: Array<{ orderMs: number; entry: SyncLogEntry }> = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const mission = d.mission as MissionId;
        if (!MISSION_ORDER.includes(mission)) return;
        const ts = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
        items.push({
          orderMs: ts,
          entry: {
            id: String(d.id ?? docSnap.id),
            timestamp: String(d.timestampLabel ?? ''),
            mission,
            summary: String(d.summary ?? ''),
            endpoint: String(d.endpoint ?? 'Firestore Cloud Sync'),
            snapshot: sanitizeParams((d.snapshot ?? {}) as MissionParams),
          },
        });
      });
      items.sort((a, b) => b.orderMs - a.orderMs);
      onUpdate(items.map((item) => item.entry));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export async function commitMissionAndLogToFirestore(
  uid: string,
  missionId: MissionId,
  params: MissionParams,
  entry: SyncLogEntry,
  knownCloudMissionIds: Set<MissionId>
): Promise<void> {
  const cleanParams = sanitizeParams(params);
  const missionPath = `users/${uid}/missions/${missionId}`;
  const missionRef = doc(db, 'users', uid, 'missions', missionId);

  try {
    let exists = knownCloudMissionIds.has(missionId);
    if (!exists) {
      const existingSnap = await getDoc(missionRef);
      exists = existingSnap.exists();
    }

    if (exists) {
      await updateDoc(missionRef, {
        ...cleanParams,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(missionRef, {
        missionId,
        ownerId: uid,
        ...cleanParams,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, missionPath);
  }

  const logId = sanitizeId(entry.id, `${Date.now()}-${missionId}`);
  const logPath = `users/${uid}/syncLogs/${logId}`;
  const logRef = doc(db, 'users', uid, 'syncLogs', logId);

  try {
    await setDoc(logRef, {
      id: logId,
      ownerId: uid,
      timestampLabel: (entry.timestamp || 'UTC').slice(0, 40),
      mission: missionId,
      summary: (entry.summary || 'Parameters synced').slice(0, 240),
      endpoint: (entry.endpoint || 'Cloud Firestore').slice(0, 120),
      snapshot: cleanParams,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }
}

export async function clearSyncLogsInFirestore(uid: string, logIds: string[]): Promise<void> {
  if (logIds.length === 0) return;
  const path = `users/${uid}/syncLogs`;
  try {
    const batch = writeBatch(db);
    for (const rawId of logIds.slice(0, 30)) {
      const safeId = sanitizeId(rawId, '');
      if (!safeId) continue;
      batch.delete(doc(db, 'users', uid, 'syncLogs', safeId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
