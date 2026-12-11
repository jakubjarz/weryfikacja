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
  private unbindButton: (() => void) | null = null;
  private unmounted = false;
  private starting = false;

  public constructor(deps: Act0Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement): void {
    this.unmounted = false;
    this.starting = false;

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
            <span id="act0-progress-label">Inicjalizacja zasobów...</span>
            <span id="act0-progress-pct">0%</span>
          </div>
          <div class="act0-progress-track">
            <div id="act0-progress-fill" class="act0-progress-fill"></div>
          </div>
        </div>
      </div>

      <footer class="act0-footer">
        <button
          id="btn-start-procedure"
          type="button"
          class="btn-institutional"
          disabled
        >
          [ ROZPOCZNIJ PROCEDURĘ ]
        </button>
        <div class="act0-legal-note">
          Połączenie szyfrowane • Sesja diagnostyczna podlega archiwizacji lokalnej
        </div>
      </footer>
    `;

    container.appendChild(screen);
    this.rootEl = screen;

    const labelEl = screen.querySelector<HTMLElement>('#act0-progress-label');
    const pctEl = screen.querySelector<HTMLElement>('#act0-progress-pct');
    const fillEl = screen.querySelector<HTMLElement>('#act0-progress-fill');
    const startBtn = screen.querySelector<HTMLButtonElement>('#btn-start-procedure');

    if (!startBtn || !labelEl || !pctEl || !fillEl) {
      return;
    }

    this.unbindButton = this.deps.haptics.bindPrimaryButton(
      startBtn,
      () => {
        if (this.starting || this.unmounted) {
          return;
        }
        this.starting = true;
        startBtn.disabled = true;
        labelEl.textContent = 'Autoryzacja kanału audio i czujników...';

        // 1. Synchronous unlock of AudioContext inside trusted gesture
        this.deps.audio.unlockFromUserGesture();

        // 2. Request gyroscope permission inside the exact same trusted gesture
        const sensorPromise = this.deps.sensors.requestPermissionFromGesture();

        // 3. Decode pre-fetched audio buffers into AudioBuffers & finish transition
        void Promise.all([
          sensorPromise,
          this.deps.audio.decodeAllRawBuffers(this.deps.assets.getRawAudioEntries()),
        ])
          .then(([gyroGranted]) => {
            if (this.unmounted) {
              return;
            }
            this.deps.telemetry.recordGyroUsed(gyroGranted);
            this.deps.audio.playSfx('ui-click', { volume: 0.8 });
            this.deps.onComplete();
          })
          .catch(() => {
            if (!this.unmounted) {
              this.deps.onComplete();
            }
          });
      },
      { requireTrustedGesture: true },
    );

    void this.deps.assets
      .preloadAll((progress) => {
        if (this.unmounted) {
          return;
        }
        fillEl.style.width = `${progress.percent}%`;
        pctEl.textContent = `${progress.percent}% (${progress.loaded}/${progress.total})`;
        labelEl.textContent = progress.currentLabel;
      })
      .then(() => {
        if (this.unmounted) {
          return;
        }
        fillEl.style.width = '100%';
        pctEl.textContent = '100%';
        labelEl.textContent = 'Pakiet kontrolny zweryfikowany.';
        startBtn.disabled = false;
      })
      .catch((err: unknown) => {
        if (this.unmounted) {
          return;
        }
        const message = err instanceof Error ? err.message : 'Błąd sieci';
        labelEl.textContent = `Ostrzeżenie: ${message}`;
        startBtn.disabled = false;
      });
  }

  public update(_dtMs: number): void {
    // Static DOM preloader
  }

  public render(): void {
    // Rendered via DOM
  }

  public unmount(): void {
    this.unmounted = true;
    this.unbindButton?.();
    this.unbindButton = null;
    this.rootEl?.remove();
    this.rootEl = null;
  }
}
