// ============================================================
// Backup, as the other apps do it: one file, footprint-backup.json, in a
// folder the person picks (Drive, Nextcloud or Syncthing keeps it), on a
// schedule and whenever Back up now is tapped; or a copy saved by hand.
// Every activity, pin and route has its own id, so two phones' backups
// merge rather than fight: a newer file from another phone is merged in
// before this phone writes its own over it.
// ============================================================

import { Capacitor } from '@capacitor/core';
import { makeBackup, restoreBackup } from '../db/backup';
import { BACKUP_FILE, readBackup, type BackupDoc } from '../domain/backup';
import { isBackupDue } from '../domain/settings';
import { FolderSync } from '../platform/folder';
import { MIME, saveFile } from '../platform/output';
import { app } from './app.svelte';

/** The moment of a backup: a value, never reactive state. */
const moment = () => new Date(Date.now());
const decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
function encode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

class BackupState {
  busy = $state(false);
  failed = $state(false);
  private running: Promise<void> | null = null;

  get native(): boolean {
    return Capacitor.isNativePlatform();
  }

  now(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  /** On opening and on coming back: if a folder is chosen and one is due. Never throws. */
  async ifDue(): Promise<void> {
    const { backupFolder, autoBackup, lastBackupAt } = app.settings;
    if (!backupFolder || app.status !== 'ready' || !isBackupDue(autoBackup, lastBackupAt)) return;
    await this.now().catch((err: unknown) => console.warn('Backup failed:', err));
  }

  private async run(): Promise<void> {
    const folder = app.settings.backupFolder;
    if (!folder) throw new Error('No backup folder chosen');
    this.busy = true;
    try {
      // Another phone's newer file: fold it in first, so writing ours loses nothing.
      const theirs = await FolderSync.read({ uri: folder.uri, file: BACKUP_FILE });
      if (theirs.data) {
        const other = (() => {
          try {
            return readBackup(decode(theirs.data!));
          } catch {
            return null;
          }
        })();
        if (other && other.deviceId !== app.settings.deviceId && other.exportedAt > (app.settings.lastBackupAt ?? '')) {
          await restoreBackup(other, 'merge');
          await app.refresh();
        }
      }
      const at = moment();
      const doc = await makeBackup(app.settings, at);
      await FolderSync.write({ uri: folder.uri, file: BACKUP_FILE, data: encode(JSON.stringify(doc)) });
      this.failed = false;
      await app.set({ lastBackupAt: at.toISOString() });
    } catch (err) {
      this.failed = true;
      throw err;
    } finally {
      this.busy = false;
    }
  }

  async readFolder(): Promise<BackupDoc | null> {
    const folder = app.settings.backupFolder;
    if (!folder) return null;
    const file = await FolderSync.read({ uri: folder.uri, file: BACKUP_FILE });
    return file.data ? readBackup(decode(file.data)) : null;
  }

  /** Picks a folder and backs up to it at once. False if none was picked. */
  async choose(): Promise<boolean> {
    const picked = await FolderSync.pick();
    if (!picked.uri) return false;
    const old = app.settings.backupFolder;
    if (old && old.uri !== picked.uri) await FolderSync.release({ uri: old.uri }).catch(() => undefined);
    await app.set({ backupFolder: { uri: picked.uri, name: picked.name ?? '' }, lastBackupAt: null, autoBackup: app.settings.autoBackup === 'off' ? 'daily' : app.settings.autoBackup });
    await this.now();
    return true;
  }

  async stop(): Promise<void> {
    const old = app.settings.backupFolder;
    await app.set({ backupFolder: null, lastBackupAt: null });
    if (old) await FolderSync.release({ uri: old.uri }).catch(() => undefined);
  }
}

export const backup = new BackupState();

/** A dated copy, saved where the person picks (a download in the browser). */
export async function saveCopy(): Promise<string | null> {
  const at = moment();
  const name = `footprint-backup-${at.toISOString().slice(0, 10)}.json`;
  const doc = await makeBackup(app.settings, at);
  return (await saveFile(name, JSON.stringify(doc), MIME.json)) ? name : null;
}

/** Restores a backup, merging or replacing, and takes its carried settings. */
export async function restore(doc: BackupDoc, mode: 'merge' | 'replace'): Promise<{ added: number; here: number }> {
  const result = await restoreBackup(doc, mode);
  if (mode === 'replace') await app.set(doc.settings);
  await app.refresh();
  return result;
}
