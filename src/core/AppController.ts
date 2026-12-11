import { Act0Preloader } from '../acts/Act0Preloader';
import { Act1ConsentCaptcha } from '../acts/Act1ConsentCaptcha';
import { Act2PhysicsCollapse } from '../acts/Act2PhysicsCollapse';
import { Act3CrtMonitor } from '../acts/Act3CrtMonitor';
import { Act4ArcadeBoss } from '../acts/Act4ArcadeBoss';
import { Act5AuditExport } from '../acts/Act5AuditExport';
import { AssetManager } from './AssetManager';
import { AudioEngine } from './AudioEngine';
import { HapticManager } from './HapticManager';
import { SensorManager } from './SensorManager';
import { TelemetryStore } from './TelemetryStore';
import type { ActId, ActTransitionPayload, SceneAct } from './types';
import { ViewportLock } from './ViewportLock';

export const ACT_DOCUMENT_TITLES: Record<ActId, string> = {
  0: 'Weryfikacja (v2.4)',
  1: 'Weryfikacja (v2.4)',
  2: 'Błąd grawitacji (500)',
  3: 'Brak sygnału — CRT',
  4: 'ZAPISZ ZMIANY (PILNE)',
  5: 'Audyt zakończony',
};

export function parseRequestedActFromSearch(search: string): ActId | null {
  const params = new URLSearchParams(search);
  const raw = params.get('act');
  if (raw === null || raw.trim() === '') {
    return null;
  }
  const num = Number(raw);
  if (Number.isInteger(num) && num >= 0 && num <= 5) {
    return num as ActId;
  }
  return null;
}

export class AppController {
  private readonly rootContainer: HTMLElement;
  private readonly viewportLock = new ViewportLock();
  public readonly assets = new AssetManager();
  public readonly audio = new AudioEngine();
  public readonly sensors = new SensorManager();
  public readonly haptics = new HapticManager();
  public readonly telemetry = new TelemetryStore();

  private activeAct: SceneAct | null = null;
  private rafId: number | null = null;
  private lastFrameMs = 0;

  public constructor(rootContainer: HTMLElement) {
    this.rootContainer = rootContainer;
  }

  public async start(): Promise<void> {
    this.viewportLock.install();
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);

    const jumpAct = parseRequestedActFromSearch(window.location.search);
    if (jumpAct !== null && jumpAct > 0) {
      // Preload assets transparently before jumping directly to Act 1..5 in dev/test inspection
      await this.assets.preloadAll();
      await this.transitionTo(jumpAct);
      return;
    }

    await this.transitionTo(0);
  }

  public async transitionTo(nextActId: ActId, payload?: ActTransitionPayload): Promise<void> {
    if (this.activeAct) {
      this.activeAct.unmount();
      this.activeAct = null;
    }

    document.title = ACT_DOCUMENT_TITLES[nextActId];
    this.rootContainer.dataset.activeAct = String(nextActId);

    const nextAct = this.createAct(nextActId);
    this.activeAct = nextAct;
    await nextAct.mount(this.rootContainer, payload);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.activeAct?.unmount();
    this.activeAct = null;
    this.sensors.stopListening();
    this.viewportLock.uninstall();
  }

  private readonly tick = (nowMs: number): void => {
    const dtMs = Math.max(0, nowMs - this.lastFrameMs);
    this.lastFrameMs = nowMs;

    if (this.activeAct) {
      this.activeAct.update(dtMs);
      this.activeAct.render();
    }

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private createAct(actId: ActId): SceneAct {
    switch (actId) {
      case 0:
        return new Act0Preloader({
          assets: this.assets,
          audio: this.audio,
          sensors: this.sensors,
          haptics: this.haptics,
          telemetry: this.telemetry,
          onComplete: () => {
            void this.transitionTo(1);
          },
        });
      case 1:
        return new Act1ConsentCaptcha({
          assets: this.assets,
          audio: this.audio,
          haptics: this.haptics,
          telemetry: this.telemetry,
          onComplete: (payload) => {
            void this.transitionTo(2, payload);
          },
        });
      case 2:
        return new Act2PhysicsCollapse({
          assets: this.assets,
          audio: this.audio,
          sensors: this.sensors,
          haptics: this.haptics,
          telemetry: this.telemetry,
          onComplete: (payload) => {
            void this.transitionTo(3, payload);
          },
        });
      case 3:
        return new Act3CrtMonitor({
          assets: this.assets,
          audio: this.audio,
          haptics: this.haptics,
          onComplete: () => {
            void this.transitionTo(4);
          },
        });
      case 4:
        return new Act4ArcadeBoss({
          assets: this.assets,
          audio: this.audio,
          haptics: this.haptics,
          telemetry: this.telemetry,
          onComplete: () => {
            void this.transitionTo(5);
          },
        });
      case 5:
        return new Act5AuditExport({
          assets: this.assets,
          audio: this.audio,
          haptics: this.haptics,
          telemetry: this.telemetry,
          onReplay: () => {
            void this.transitionTo(0);
          },
        });
    }
  }
}
