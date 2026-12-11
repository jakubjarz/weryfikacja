import { assetUrl, type AssetManager } from '../core/AssetManager';
import type { AudioEngine } from '../core/AudioEngine';
import type { HapticManager } from '../core/HapticManager';
import type { SensorManager } from '../core/SensorManager';
import type { TelemetryStore } from '../core/TelemetryStore';
import type { SceneAct } from '../core/types';

export function formatCaseNumber(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `SPRAWA: ${year}/${month}/404-B`;
}

export interface ScriptedPreloadState {
  exactPercent: number;
  displayPercent: number;
  label: string;
  finished: boolean;
}

/**
 * Scripted comedic bureaucratic preloader timeline:
 * 1. 0..20s: +7% every 2s (0, 7, 14, 21, 28, 35, 42, 49, 56, 63%)
 * 2. 20..23s: freezes at 67% for 3s
 * 3. 23..26s: freezes at 69% for 3s
 * 4. 26..26.6s: drops back to 2%
 * 5. 26.6..30.6s: smoothly glides from 2% to 97% over 4s
 * 6. >=30.6s: stops permanently at 97%
 */
export function computeScriptedPreloadState(elapsedMs: number): ScriptedPreloadState {
  const t = Math.max(0, elapsedMs);

  // Phase 1: +7% every 2000 ms (10 intervals: 0% through 63%)
  if (t < 20_000) {
    const step = Math.floor(t / 2000); // 0..9
    const pct = step * 7;
    return {
      exactPercent: pct,
      displayPercent: pct,
      label: 'Pobieranie pakietu kontrolnego...',
      finished: false,
    };
  }

  // Phase 2: freeze at 67% for 3000 ms
  if (t < 23_000) {
    return {
      exactPercent: 67,
      displayPercent: 67,
      label: 'Weryfikacja sum kontrolnych...',
      finished: false,
    };
  }

  // Phase 3: freeze at 69% for 3000 ms
  if (t < 26_000) {
    return {
      exactPercent: 69,
      displayPercent: 69,
      label: 'Kalibracja bufora zgodności...',
      finished: false,
    };
  }

  // Phase 4: drop back to 2%
  if (t < 26_600) {
    return {
      exactPercent: 2,
      displayPercent: 2,
      label: 'Błąd spójności — cofanie pakietu...',
      finished: false,
    };
  }

  // Phase 5: smooth 4000 ms glide from 2% to 97%
  if (t < 30_600) {
    const progress = (t - 26_600) / 4000;
    const exact = 2 + progress * (97 - 2);
    const disp = Math.min(97, Math.floor(exact));
    return {
      exactPercent: exact,
      displayPercent: disp,
      label: 'Ponowna synchronizacja pakietu...',
      finished: false,
    };
  }

  // Phase 6: permanently locked at 97%
  return {
    exactPercent: 97,
    displayPercent: 97,
    label: 'Pakiet kontrolny gotowy (97%).',
    finished: true,
  };
}

export interface Act0Deps {
  assets: AssetManager;
  audio: AudioEngine;
  sensors: SensorManager;
  haptics: HapticManager;
  telemetry: TelemetryStore;
  onComplete: () => void;
}

export class Act0Preloader implements SceneAct {
  public readonly id = 0 as const;
  private readonly deps: Act0Deps;
  private rootEl: HTMLElement | null = null;
  private labelEl: HTMLElement | null = null;
  private pctEl: HTMLElement | null = null;
  private fillEl: HTMLElement | null = null;
  private startBtn: HTMLButtonElement | null = null;

  private unbindButton: (() => void) | null = null;
  private timers: number[] = [];
  private unmounted = false;

  private elapsedMs = 0;
  private timeScale = 1;
  private assetsReady = false;
  private scriptReady = false;
  private buttonUnlockedForUser = false;

  private clickStage: 0 | 1 | 2 | 3 = 0;
  private stageAnimating = false;
  private dropToBottomPx = 72;
  private rightDropAngleDeg = 12.5;
  private audioUnlockPromise: Promise<void> | null = null;

  public constructor(deps: Act0Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement): void {
    this.unmounted = false;
    this.elapsedMs = 0;
    this.assetsReady = this.deps.assets.loaded;
    this.scriptReady = false;
    this.buttonUnlockedForUser = false;
    this.clickStage = 0;
    this.stageAnimating = false;
    this.audioUnlockPromise = null;

    // Optional ?fastPreload=1 multiplier strictly for automated test verification
    const params = new URLSearchParams(window.location.search);
    this.timeScale = params.get('fastPreload') === '1' ? 15 : 1;

    const screen = document.createElement('section');
    screen.className = 'act-screen act0-preloader';
    screen.id = 'act0-screen';

    const caseNumber = formatCaseNumber();
    const sealSrc = assetUrl('assets/images/agency-seal.png');

    screen.innerHTML = `
      <header class="act0-top-bar">
        <span>JEDNOSTKA AUDYTU CYFROWEGO</span>
        <span>FORMULARZ v2.4</span>
      </header>

      <div class="act0-center">
        <div class="act0-seal-wrap">
          <img
            id="act0-seal-image"
            class="act0-seal-img"
            src="${sealSrc}"
            alt="Pieczęć Państwowej Inspekcji Zgodności"
          />
        </div>
        <h1 class="act0-title">CENTRALNY SYSTEM WERYFIKACJI</h1>
        <div id="act0-case-number" class="act0-case-badge">${caseNumber}</div>
        <p class="act0-subtitle">
          Trwa inicjalizacja pakietu kontrolnego i kalibracja parametrów zgodności stanowiska.
        </p>

        <div class="act0-progress-box" aria-live="polite">
          <div class="act0-progress-meta">
            <span id="act0-progress-label">Pobieranie pakietu kontrolnego...</span>
            <span id="act0-progress-pct">0%</span>
          </div>
          <div class="act0-progress-track">
            <div id="act0-progress-fill" class="act0-progress-fill"></div>
          </div>
        </div>

        <div class="act0-legal-note">
          Połączenie szyfrowane • Sesja diagnostyczna podlega archiwizacji lokalnej
        </div>
      </div>

      <footer class="act0-footer">
        <button
          id="btn-start-procedure"
          type="button"
          class="btn-institutional"
          data-click-stage="0"
          disabled
        >
          [ ROZPOCZNIJ PROCEDURĘ ]
        </button>
      </footer>
    `;

    container.appendChild(screen);
    this.rootEl = screen;

    this.labelEl = screen.querySelector<HTMLElement>('#act0-progress-label');
    this.pctEl = screen.querySelector<HTMLElement>('#act0-progress-pct');
    this.fillEl = screen.querySelector<HTMLElement>('#act0-progress-fill');
    this.startBtn = screen.querySelector<HTMLButtonElement>('#btn-start-procedure');

    if (!this.startBtn || !this.labelEl || !this.pctEl || !this.fillEl) {
      return;
    }

    this.unbindButton = this.deps.haptics.bindPrimaryButton(
      this.startBtn,
      () => {
        this.handleStartButtonClick();
      },
      { requireTrustedGesture: true },
    );

    void this.deps.assets
      .preloadAll()
      .then(() => {
        if (this.unmounted) {
          return;
        }
        this.assetsReady = true;
        this.tryEnableStartButton();
      })
      .catch((err: unknown) => {
        if (this.unmounted) {
          return;
        }
        this.assetsReady = true;
        if (this.labelEl) {
          const message = err instanceof Error ? err.message : 'Błąd sieci';
          this.labelEl.textContent = `Ostrzeżenie: ${message}`;
        }
        this.tryEnableStartButton();
      });
  }

  public update(dtMs: number): void {
    if (this.unmounted || !this.fillEl || !this.pctEl || !this.labelEl) {
      return;
    }

    if (!this.scriptReady) {
      this.elapsedMs += Math.max(0, Math.min(100, dtMs)) * this.timeScale;
      const state = computeScriptedPreloadState(this.elapsedMs);

      this.fillEl.style.width = `${state.exactPercent.toFixed(2)}%`;
      this.pctEl.textContent = `${state.displayPercent}%`;
      this.labelEl.textContent = state.label;

      if (state.finished) {
        this.scriptReady = true;
        // Permanently stays at 97%
        this.fillEl.style.width = '97%';
        this.pctEl.textContent = '97%';
        this.tryEnableStartButton();
      }
    }
  }

  public render(): void {
    // Driven by DOM + Web Animations API
  }

  public unmount(): void {
    this.unmounted = true;
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers = [];
    this.unbindButton?.();
    this.unbindButton = null;
    this.rootEl?.remove();
    this.rootEl = null;
    this.labelEl = null;
    this.pctEl = null;
    this.fillEl = null;
    this.startBtn = null;
  }

  private tryEnableStartButton(): void {
    if (this.buttonUnlockedForUser || !this.assetsReady || !this.scriptReady || !this.startBtn) {
      return;
    }
    this.buttonUnlockedForUser = true;
    this.startBtn.disabled = false;
  }

  private ensureAudioAndSensorsUnlocked(): Promise<void> {
    if (this.audioUnlockPromise) {
      return this.audioUnlockPromise;
    }
    this.deps.audio.unlockFromUserGesture();
    const sensorPromise = this.deps.sensors.requestPermissionFromGesture();

    this.audioUnlockPromise = Promise.all([
      sensorPromise,
      this.deps.audio.decodeAllRawBuffers(this.deps.assets.getRawAudioEntries()),
    ])
      .then(([gyroGranted]) => {
        if (!this.unmounted) {
          this.deps.telemetry.recordGyroUsed(gyroGranted);
        }
      })
      .catch(() => undefined);

    return this.audioUnlockPromise;
  }

  private measureDropGeometry(): void {
    if (!this.rootEl || !this.startBtn) {
      return;
    }
    const screenRect = this.rootEl.getBoundingClientRect();
    const btnRect = this.startBtn.getBoundingClientRect();
    const gapBottom = Math.max(40, Math.round(screenRect.bottom - btnRect.bottom - 2));
    const effectiveArm = Math.max(200, btnRect.width * 0.94);
    const sinTheta = Math.min(0.48, gapBottom / effectiveArm);
    const angleDeg = (Math.asin(sinTheta) * 180) / Math.PI;

    this.dropToBottomPx = gapBottom;
    this.rightDropAngleDeg = Number(angleDeg.toFixed(2));
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const id = window.setTimeout(() => {
      if (!this.unmounted) {
        fn();
      }
    }, delayMs);
    this.timers.push(id);
  }

  private handleStartButtonClick(): void {
    const btn = this.startBtn;
    if (!btn || this.unmounted || this.stageAnimating) {
      return;
    }

    const unlockTask = this.ensureAudioAndSensorsUnlocked();

    if (this.clickStage === 0) {
      // Click 1: Right side breaks loose, drops down and hits the bottom of the screen!
      this.measureDropGeometry();
      this.clickStage = 1;
      this.stageAnimating = true;
      btn.dataset.clickStage = '1';
      btn.style.transformOrigin = '3% 50%';

      const a = this.rightDropAngleDeg;
      if (typeof btn.animate === 'function') {
        btn.animate(
          [
            { transform: 'translateY(0px) rotate(0deg)', offset: 0 },
            { transform: `translateY(0px) rotate(${a}deg)`, offset: 0.56 },
            { transform: `translateY(0px) rotate(${(a * 0.78).toFixed(2)}deg)`, offset: 0.73 },
            { transform: `translateY(0px) rotate(${a}deg)`, offset: 0.88 },
            { transform: `translateY(0px) rotate(${(a * 0.93).toFixed(2)}deg)`, offset: 0.95 },
            { transform: `translateY(0px) rotate(${a}deg)`, offset: 1 },
          ],
          {
            duration: 420,
            easing: 'ease-in',
            fill: 'forwards',
          },
        );
      }
      btn.style.transform = `translateY(0px) rotate(${a}deg)`;

      this.scheduleTimer(() => {
        void unlockTask.then(() => {
          this.deps.audio.playSfx('hit-01', { volume: 0.85, playbackRate: 0.92 });
        });
        this.deps.haptics.pulse(18);
      }, 220);

      this.scheduleTimer(() => {
        this.stageAnimating = false;
      }, 360);
      return;
    }

    if (this.clickStage === 1) {
      // Click 2: Left side breaks loose, drops down and hits the bottom of the screen!
      this.clickStage = 2;
      this.stageAnimating = true;
      btn.dataset.clickStage = '2';

      const a = this.rightDropAngleDeg;
      const y = this.dropToBottomPx;
      if (typeof btn.animate === 'function') {
        btn.animate(
          [
            { transform: `translateY(0px) rotate(${a}deg)`, offset: 0 },
            { transform: `translateY(${y}px) rotate(-1.6deg)`, offset: 0.56 },
            { transform: `translateY(${Math.round(y * 0.84)}px) rotate(1.8deg)`, offset: 0.74 },
            { transform: `translateY(${y}px) rotate(-0.6deg)`, offset: 0.9 },
            { transform: `translateY(${y}px) rotate(0deg)`, offset: 1 },
          ],
          {
            duration: 420,
            easing: 'ease-in',
            fill: 'forwards',
          },
        );
      }
      btn.style.transform = `translateY(${y}px) rotate(0deg)`;

      this.scheduleTimer(() => {
        this.deps.audio.playSfx('hit-02', { volume: 0.9, playbackRate: 0.86 });
        this.deps.haptics.pulse([20, 30, 14]);
      }, 220);

      this.scheduleTimer(() => {
        this.stageAnimating = false;
      }, 360);
      return;
    }

    if (this.clickStage === 2) {
      // Click 3: Falls completely off the bottom of the screen and transitions to Act 1!
      this.clickStage = 3;
      this.stageAnimating = true;
      btn.dataset.clickStage = '3';
      btn.disabled = true;

      const y = this.dropToBottomPx;
      const offscreenY = y + 210;
      if (typeof btn.animate === 'function') {
        btn.animate(
          [
            { transform: `translateY(${y}px) rotate(0deg)`, opacity: 1 },
            { transform: `translateY(${offscreenY}px) rotate(8deg)`, opacity: 0.95 },
          ],
          {
            duration: 380,
            easing: 'cubic-bezier(0.5, 0, 0.95, 0.45)',
            fill: 'forwards',
          },
        );
      }
      btn.style.transform = `translateY(${offscreenY}px) rotate(8deg)`;

      this.deps.audio.playSfx('switch-unlock', { volume: 0.85, playbackRate: 0.9 });
      this.deps.haptics.pulse(24);

      this.scheduleTimer(() => {
        void unlockTask.finally(() => {
          if (!this.unmounted) {
            this.deps.onComplete();
          }
        });
      }, 390);
    }
  }
}
