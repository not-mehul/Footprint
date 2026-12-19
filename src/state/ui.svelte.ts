// ============================================================
// Navigation and transient UI state: which section is showing, the
// screens opened over it, the toast, confirms, and the overlay stack
// Android's back button closes from the top (style.md §14).
// ============================================================

import { navigate, showNew } from 'dusk-dawn';
import type { WaypointCategory } from '../domain/model';

export type Tab = 'map' | 'activities' | 'routes' | 'maps';
export const TABS: readonly Tab[] = ['map', 'activities', 'routes', 'maps'];

/** A screen opened over the sections, a level deeper (style.md §11.2). */
export type Screen =
  | { kind: 'settings' }
  | { kind: 'live' }
  | { kind: 'activity'; id: string; fresh?: boolean }
  | { kind: 'route'; id: string }
  | { kind: 'planner'; routeId?: string }
  | { kind: 'area' }
  | { kind: 'discover' }
  | { kind: 'trail'; id: number }
  | { kind: 'record' }
  | { kind: 'cut'; id: string; mode: 'trim' | 'split' };

export type ToastKind = 'success' | 'error' | 'info' | 'celebrate';

export interface ToastAction {
  label: string;
  run: () => void;
  /** Called when the toast goes away without the action being taken. */
  dismissed?: () => void;
}

export interface Toast {
  message: string;
  kind: ToastKind;
  key: number;
  action?: ToastAction;
  leaving?: boolean;
  /** The navigation it was raised in: a toast without an action ends when its screen is left. */
  visit: number;
}

export interface ConfirmRequest {
  title: string;
  message: string;
  action: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

export const TOAST_MS = 4000;
export const TOAST_ACTION_MS = 6000;
const TOAST_EXIT_MS = 160;

class UiState {
  tab = $state<Tab>('map');
  /** Screens over the sections, deepest last. */
  screens = $state.raw<Screen[]>([]);
  toast = $state.raw<Toast | null>(null);
  confirmRequest = $state.raw<ConfirmRequest | null>(null);
  /** The start choices (Run, Hike, Follow a route) are open. */
  startChoices = $state(false);
  /** The add-route choices are open. */
  routeChoices = $state(false);
  /** The add-map choices are open. */
  mapChoices = $state(false);
  /** A waypoint being added or edited, in its sheet. */
  waypointDraft = $state.raw<WaypointDraft | null>(null);
  /** A file read in and waiting for the person to say what it becomes. */
  importing = $state.raw<{ name: string; text: string } | null>(null);
  /** The trip plan's time to be back by has come: the banner says so. */
  tripDue = $state(false);
  /** A restore preview is open for this backup text. */
  restoring = $state.raw<string | null>(null);

  private closers: (() => void)[] = [];
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private toastKey = 0;
  private toastHolds = 0;
  /** Counts navigations as they are asked for, before their transition runs. */
  private visit = 0;

  get screen(): Screen | null {
    return this.screens[this.screens.length - 1] ?? null;
  }

  /** Shows a section. Between sections nothing slides but the content (axisStage). */
  go(tab: Tab): void {
    if (this.screens.length) {
      const visit = ++this.visit;
      void navigate('back', () => {
        this.screens = [];
        this.tab = tab;
        globalThis.scrollTo?.({ top: 0 });
        this.leftScreen(visit);
      });
      return;
    }
    if (tab === this.tab) {
      globalThis.scrollTo?.({ top: 0 });
      return;
    }
    this.tab = tab;
    globalThis.scrollTo?.({ top: 0 });
  }

  /** Opens a screen a level deeper; `replace` swaps the top one instead (Stop → summary). */
  open(screen: Screen, replace = false): void {
    const visit = ++this.visit;
    void navigate('forward', () => {
      this.screens = replace ? [...this.screens.slice(0, -1), screen] : [...this.screens, screen];
      globalThis.scrollTo?.({ top: 0 });
      this.leftScreen(visit);
    });
  }

  /** Back out of the top screen. */
  close(): void {
    if (!this.screens.length) return;
    const visit = ++this.visit;
    void navigate('back', () => {
      this.screens = this.screens.slice(0, -1);
      globalThis.scrollTo?.({ top: 0 });
      this.leftScreen(visit);
    });
  }

  /**
   * A toast said about a screen goes with it, so a celebration doesn't follow
   * the reader onto the next one. One with an action (Undo) stays its time.
   */
  private leftScreen(visit: number): void {
    const toast = this.toast;
    if (toast && !toast.action && !toast.leaving && toast.visit < visit) this.dismissToast(toast.key);
  }

  /** Shows one toast, replacing any current one. */
  notify(message: string, kind: ToastKind = 'info', action?: ToastAction): void {
    if (!this.toast?.leaving) this.toast?.action?.dismissed?.();
    this.toast = { message, kind, key: ++this.toastKey, action, visit: this.visit };
    this.resumeToast();
  }

  holdToast(): () => void {
    this.toastHolds += 1;
    this.pauseToast();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.toastHolds -= 1;
      this.resumeToast();
    };
  }

  pauseToast(): void {
    clearTimeout(this.toastTimer);
  }

  resumeToast(): void {
    clearTimeout(this.toastTimer);
    const toast = this.toast;
    if (!toast || this.toastHolds > 0) return;
    this.toastTimer = setTimeout(() => this.dismissToast(toast.key), toast.action ? TOAST_ACTION_MS : TOAST_MS);
  }

  dismissToast(key: number): void {
    const toast = this.toast;
    if (toast?.key !== key || toast.leaving) return;
    clearTimeout(this.toastTimer);
    toast.action?.dismissed?.();
    this.toast = { ...toast, action: undefined, leaving: true };
    setTimeout(() => {
      if (this.toast?.key === key) this.toast = null;
    }, TOAST_EXIT_MS);
  }

  actOnToast(): void {
    const toast = this.toast;
    if (!toast?.action) return;
    clearTimeout(this.toastTimer);
    this.toast = null;
    toast.action.run();
  }

  /** Asks in a confirm modal (style.md §8.10). Only for what can't be undone. */
  confirm(request: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
    this.confirmRequest?.resolve(false);
    return new Promise((resolve) => {
      this.confirmRequest = {
        ...request,
        resolve: (ok) => {
          this.confirmRequest = null;
          resolve(ok);
        },
      };
    });
  }

  /** Brings something just made into view with a glow (style.md §11.2). */
  spotlight(selector: string): void {
    if (typeof document === 'undefined') return;
    let frames = 0;
    const land = () => {
      const el = [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.getClientRects().length > 0);
      if (!el && ++frames < 60) {
        requestAnimationFrame(land);
        return;
      }
      showNew(el);
    };
    requestAnimationFrame(land);
  }

  pushOverlay(close: () => void): () => void {
    this.closers.push(close);
    return () => {
      this.closers = this.closers.filter((c) => c !== close);
    };
  }

  /** Android back. Returns false when the app should go to the background. */
  back(): boolean {
    const close = this.closers.pop();
    if (close) {
      close();
      return true;
    }
    if (this.screens.length) {
      this.close();
      return true;
    }
    if (this.tab !== 'map') {
      this.go('map');
      return true;
    }
    return false;
  }
}

export interface WaypointDraft {
  id?: string;
  sessionId: string | null;
  routeId: string | null;
  latitude: number;
  longitude: number;
  elevationMeters: number | null;
  /** What a new pin starts as (from a place tapped on the map). */
  name?: string;
  category?: WaypointCategory;
}

export const ui = new UiState();
