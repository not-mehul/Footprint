import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, openTileDatabase, useDatabases } from '../../src/db/database';
import { makeBackup, restoreBackup } from '../../src/db/backup';
import { addPoints, deleteSession, listSessions, loadSettings, putRoute, putSession, putWaypoint, restoreSession, sessionPoints, takeSession } from '../../src/db/store';
import { BackupError, readBackup } from '../../src/domain/backup';
import type { Session } from '../../src/domain/model';
import { walk } from './fixtures';

let n = 0;
beforeEach(() => {
  n++;
  useDatabases({ main: openDatabase(`test-${n}`), tiles: openTileDatabase(`test-tiles-${n}`) });
});

const session = (id: string, start = 1_700_000_000_000): Session => ({
  id, name: 'Run', type: 'run', status: 'done', startTime: start, endTime: start + 60_000, totalDistanceMeters: 180, movingTimeMs: 60_000,
  elapsedTimeMs: 60_000, elevationGainMeters: 0, elevationLossMeters: 0, routeId: null, syncedToHealthConnect: false, barometric: false, note: '', updatedAt: 0,
});

describe('store', () => {
  it('keeps settings with defaults', async () => {
    const s = await loadSettings();
    expect(s.offRouteThresholdM).toBe(40);
    expect((await loadSettings()).deviceId).toBe(s.deviceId);
  });

  it('deletes an activity with its points and pins, and puts it back', async () => {
    await putSession(session('a'));
    await addPoints(walk({ seconds: 60, sessionId: 'a' }));
    await putWaypoint({ id: 'w', sessionId: 'a', routeId: null, name: 'Tap', note: '', category: 'water', latitude: 1, longitude: 1, elevationMeters: null, createdAt: 1, updatedAt: 1 });
    const held = await takeSession('a');
    await deleteSession('a');
    expect(await listSessions()).toHaveLength(0);
    expect(await sessionPoints('a')).toHaveLength(0);
    await restoreSession(held!);
    expect(await sessionPoints('a')).toHaveLength(61);
  });

  it('backs up and restores, merging or replacing', async () => {
    await putSession(session('a'));
    await addPoints(walk({ seconds: 30, sessionId: 'a' }));
    await putRoute({ id: 'r', name: 'R', source: 'planned', distanceMeters: 1, elevationGainMeters: 0, elevationLossMeters: 0, coordinates: [[1, 1], [2, 2]], plan: null, createdAt: 1, updatedAt: 1 });
    const settings = await loadSettings();
    const doc = readBackup(JSON.stringify(await makeBackup(settings)));
    expect(doc.sessions[0]!.points).toHaveLength(31);

    await putSession(session('b', 1_800_000_000_000));
    const merged = await restoreBackup(doc, 'merge');
    expect(merged.here).toBe(1);
    expect((await listSessions()).map((s) => s.id)).toEqual(['b', 'a']);

    await restoreBackup(doc, 'replace');
    expect((await listSessions()).map((s) => s.id)).toEqual(['a']);
    expect(await sessionPoints('a')).toHaveLength(31);
  });

  it('refuses files that are not backups', () => {
    expect(() => readBackup('nope')).toThrow(BackupError);
    expect(() => readBackup('{"app":"habitual"}')).toThrow(BackupError);
    expect(() => readBackup('{"app":"footprint","version":99}')).toThrow(BackupError);
    expect(readBackup('{"app":"footprint","version":1,"sessions":[{"id":"x"},"junk"]}').sessions).toHaveLength(0);
  });
});
