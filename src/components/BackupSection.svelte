<script lang="ts">
  // Your data (style.md §8.17, §8.27): the backup folder and how often,
  // Back up now, a copy saved by hand, and restoring from a file or the
  // folder through a preview that asks Merge or Replace first.
  import { RestorePreview, WavyProgress, fitSegments } from 'dusk-dawn';
  import { BackupError, readBackup, type BackupDoc } from '../domain/backup';
  import type { AutoBackup } from '../domain/settings';
  import { formatDay } from '../domain/units';
  import { app } from '../state/app.svelte';
  import { backup, restore, saveCopy } from '../state/backup.svelte';
  import { ui } from '../state/ui.svelte';
  import Icon from './ui/Icon.svelte';
  import Modal from './ui/Modal.svelte';

  const settings = $derived(app.settings);
  const EVERY: { value: AutoBackup; label: string }[] = [
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'off', label: 'Off' },
  ];

  let preview = $state.raw<BackupDoc | null>(null);
  let here = $state.raw<{ sessions: number; routes: number; waypoints: number } | null>(null);
  let mode = $state<'merge' | 'replace'>('merge');
  let reading = $state(false);
  let restoring = $state(false);

  const status = $derived.by(() => {
    if (backup.busy) return 'Backing up…';
    if (backup.failed) return 'The last backup didn’t finish. Check the folder is still there.';
    if (settings.lastBackupAt) return `Last backed up ${formatDay(Date.parse(settings.lastBackupAt))}.`;
    return '';
  });

  async function backUp() {
    try {
      await backup.now();
      ui.notify('Backed up.', 'success');
    } catch {
      ui.notify('Couldn’t back up. Check the folder is still there.', 'error');
    }
  }

  async function choose() {
    try {
      await backup.choose();
    } catch {
      ui.notify('Couldn’t back up to that folder.', 'error');
    }
  }

  async function copy() {
    try {
      const name = await saveCopy();
      if (name) ui.notify(`Saved “${name}”.`, 'success');
    } catch {
      ui.notify('Couldn’t save a copy. Try again.', 'error');
    }
  }

  const PROBLEM: Record<string, string> = {
    'not-json': 'That file isn’t a backup: it isn’t JSON.',
    'not-footprint': 'That file is another app’s backup, not Footprint’s.',
    newer: 'That backup is from a newer Footprint. Update the app, then restore it.',
  };
  function failed(err: unknown) {
    ui.notify(err instanceof BackupError ? (PROBLEM[err.message] ?? 'Couldn’t read that backup.') : 'Couldn’t read that backup.', 'error');
  }
  async function show(doc: BackupDoc) {
    here = await app.counts();
    preview = doc;
  }
  async function pickFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    reading = true;
    try {
      await show(readBackup(await file.text()));
    } catch (err) {
      failed(err);
    } finally {
      reading = false;
    }
  }
  async function fromFolder() {
    reading = true;
    try {
      const doc = await backup.readFolder();
      if (doc) await show(doc);
      else ui.notify('There’s no Footprint backup in that folder yet.', 'error');
    } catch (err) {
      failed(err);
    } finally {
      reading = false;
    }
  }
  async function confirm(chosen: 'merge' | 'replace') {
    if (!preview || restoring) return;
    restoring = true;
    try {
      const { added } = await restore(preview, chosen);
      ui.notify(chosen === 'merge' ? `Merged. ${added} new ${added === 1 ? 'activity' : 'activities'} added.` : 'Restored.', 'success');
    } catch {
      ui.notify('The restore didn’t finish. Nothing on the phone was lost.', 'error');
    } finally {
      restoring = false;
      preview = null;
    }
  }
</script>

<h2 class="t-section-label section-label">Your data</h2>
<div class="panel settings-group" id="backupSection">
  {#if backup.native}
    <div class="settings-row">
      <span class="settings-row-icon"><Icon name="folder" size={20} /></span>
      <span class="settings-row-text">
        <span class="settings-row-title">Backup folder</span>
        <span class="settings-row-hint" id="backupFolder">{settings.backupFolder ? settings.backupFolder.name || 'Chosen' : 'A folder Drive, Nextcloud or Syncthing keeps'}</span>
      </span>
      <button type="button" class="btn btn-muted" disabled={backup.busy} onclick={choose}>{settings.backupFolder ? 'Change' : 'Choose'}</button>
    </div>
    {#if settings.backupFolder}
      <div class="settings-row">
        <span class="settings-row-text"><span class="settings-row-title" id="backupEveryLabel">Back up</span></span>
        <div class="segmented" role="radiogroup" aria-labelledby="backupEveryLabel" use:fitSegments>
          {#each EVERY as opt (opt.value)}
            <button type="button" role="radio" aria-checked={settings.autoBackup === opt.value} onclick={() => void app.set({ autoBackup: opt.value })}>{opt.label}</button>
          {/each}
        </div>
      </div>
      <div class="btn-row backup-actions">
        <button type="button" class="btn btn-muted" onclick={() => void backup.stop()}>Stop</button>
        <button type="button" class="btn btn-primary" id="btnBackupNow" disabled={backup.busy} onclick={backUp}>Back up now</button>
      </div>
      {#if backup.busy}<WavyProgress label="Backing up" />{/if}
      <p class="t-hint backup-status" class:is-warning={backup.failed} role="status">{status}</p>
    {/if}
  {/if}
  <div class="settings-row">
    <span class="settings-row-icon"><Icon name="save" size={20} /></span>
    <span class="settings-row-text">
      <span class="settings-row-title">Save a copy</span>
      <span class="settings-row-hint">Every activity, route and pin in one file</span>
    </span>
    <button type="button" class="btn btn-muted" id="btnSaveCopy" onclick={copy}>Save</button>
  </div>
  <div class="settings-row">
    <span class="settings-row-icon"><Icon name="history" size={20} /></span>
    <span class="settings-row-text">
      <span class="settings-row-title">Restore</span>
      <span class="settings-row-hint">From a backup file; you’ll see it first</span>
    </span>
    <label class="btn btn-muted file-button" class:is-busy={reading}>
      Choose file
      <input type="file" id="restoreFile" class="visually-hidden" accept=".json,application/json" disabled={reading} onchange={(e) => void pickFile(e.currentTarget)} />
    </label>
  </div>
  {#if settings.backupFolder}
    <div class="settings-row">
      <span class="settings-row-icon"><Icon name="folder" size={20} /></span>
      <span class="settings-row-text"><span class="settings-row-title">Restore from the folder</span></span>
      <button type="button" class="btn btn-muted" disabled={reading} onclick={fromFolder}>Restore</button>
    </div>
  {/if}
</div>

{#if preview && here}
  <Modal title="Restore this backup?" closeLabel="Close" onclose={() => !restoring && (preview = null)}>
    <RestorePreview
      made={preview.exportedAt ? `Made ${preview.deviceId === settings.deviceId ? 'on this phone' : 'on another phone'} on ${formatDay(Date.parse(preview.exportedAt))}` : undefined}
      rows={[
        { label: 'Activities', here: here.sessions, backup: preview.sessions.length },
        { label: 'Routes', here: here.routes, backup: preview.routes.length },
        { label: 'Pins', here: here.waypoints, backup: preview.waypoints.length },
      ]}
      labels={{
        what: 'What',
        here: 'This phone',
        backup: 'Backup',
        mode: 'This phone already has some of it',
        merge: 'Merge',
        replace: 'Replace',
        mergeHint: 'Add what the backup has; keep what only this phone has.',
        replaceHint: 'Only the backup’s activities, routes and pins are left.',
        cancel: 'Cancel',
      }}
      bind:mode
      busy={restoring}
      onconfirm={confirm}
      oncancel={() => !restoring && (preview = null)}
    />
  </Modal>
{/if}
