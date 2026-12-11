import {
  renderAuditCardPngBlob,
  shareOrDownloadPngBlob,
} from '../audit/AuditCardRenderer';
import { evaluateTelemetryAudit } from '../audit/AuditEngine';
import type { AssetManager } from '../core/AssetManager';
import type { AudioEngine } from '../core/AudioEngine';
import type { HapticManager } from '../core/HapticManager';
import type { TelemetryStore } from '../core/TelemetryStore';
import type { SceneAct } from '../core/types';

export interface Act5Deps {
  assets: AssetManager;
  audio: AudioEngine;
  haptics: HapticManager;
  telemetry: TelemetryStore;
  onReplay: () => void;
}

export class Act5AuditExport implements SceneAct {
  public readonly id = 5 as const;
  private readonly deps: Act5Deps;

  private rootEl: HTMLElement | null = null;
  private pngBlob: Blob | null = null;
  private previewUrl: string | null = null;
  private stampTimerId: number | null = null;
  private unmounted = false;
  private cleanupFns: Array<() => void> = [];

  public constructor(deps: Act5Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement): void {
    this.unmounted = false;
    const snapshot = this.deps.telemetry.getSnapshot();
    const report = evaluateTelemetryAudit(snapshot);

    const screen = document.createElement('section');
    screen.className = 'act-screen act5-audit';
    screen.id = 'act5-screen';

    screen.innerHTML = `
      <div class="act5-preview-frame">
        <img
          id="act5-certificate-img"
          class="act5-card-img"
          alt="Protokół Weryfikacji — ${report.archetypeTitle}"
        />
      </div>

      <div class="act5-actions">
        <div id="act5-toast" class="act5-toast" aria-live="polite"></div>
        <button id="btn-export-png" type="button" class="btn-audit-share" disabled>
          [ UDOSTĘPNIJ / POBIERZ PNG ]
        </button>
        <button id="btn-replay" type="button" class="btn-audit-replay">
          [ ZAGRAJ PONOWNIE ]
        </button>
      </div>
    `;

    container.appendChild(screen);
    this.rootEl = screen;

    const imgEl = screen.querySelector<HTMLImageElement>('#act5-certificate-img');
    const toastEl = screen.querySelector<HTMLElement>('#act5-toast');
    const exportBtn = screen.querySelector<HTMLButtonElement>('#btn-export-png');
    const replayBtn = screen.querySelector<HTMLButtonElement>('#btn-replay');

    this.deps.audio.playSfx('audit-fanfare', { volume: 0.72 });
    this.stampTimerId = window.setTimeout(() => {
      if (!this.unmounted) {
        this.deps.audio.playSfx('stamp-thud', { volume: 0.85 });
        this.deps.haptics.pulse([22, 35, 18]);
      }
    }, 420);

    void renderAuditCardPngBlob(report, snapshot, this.deps.assets)
      .then(async (blob) => {
        if (this.unmounted) {
          return;
        }
        this.pngBlob = blob;
        const headBytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
        const headerHex = Array.from(headBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const appEl = document.getElementById('app');
        if (appEl) {
          appEl.dataset.auditPngMime = blob.type;
          appEl.dataset.auditPngHeader = headerHex;
          appEl.dataset.auditPngSize = String(blob.size);
        }
        this.previewUrl = URL.createObjectURL(blob);
        if (imgEl) {
          imgEl.src = this.previewUrl;
        }
        if (exportBtn) {
          exportBtn.disabled = false;
        }
      })
      .catch((err: unknown) => {
        if (toastEl && !this.unmounted) {
          toastEl.textContent =
            err instanceof Error ? err.message : 'Błąd renderowania karty PNG';
        }
      });

    if (exportBtn) {
      const unbindExport = this.deps.haptics.bindPrimaryButton(
        exportBtn,
        () => {
          if (!this.pngBlob) {
            return;
          }
          this.deps.audio.playSfx('ui-click', { volume: 0.8 });
          void shareOrDownloadPngBlob(this.pngBlob).then((rec) => {
            const appEl = document.getElementById('app');
            if (appEl) {
              appEl.dataset.auditExportMethod = rec.method;
              appEl.dataset.auditPngHeader = rec.headerHex;
              appEl.dataset.auditPngMime = rec.mimeType;
            }
            if (this.unmounted || !toastEl) {
              return;
            }
            if (rec.method === 'share') {
              toastEl.textContent = 'Udostępniono: protokol-weryfikacji.png';
            } else if (rec.method === 'download') {
              toastEl.textContent = `Pobrano: ${rec.filename} (${Math.round(rec.sizeBytes / 1024)} KB)`;
            } else {
              toastEl.textContent = 'Anulowano arkusz udostępniania.';
            }
          });
        },
        { requireTrustedGesture: true },
      );
      this.cleanupFns.push(unbindExport);
    }

    if (replayBtn) {
      const unbindReplay = this.deps.haptics.bindPrimaryButton(replayBtn, () => {
        this.deps.audio.playSfx('ui-click', { volume: 0.8 });
        this.deps.telemetry.reset();
        this.deps.onReplay();
      });
      this.cleanupFns.push(unbindReplay);
    }
  }

  public update(_dtMs: number): void {
    // Static DOM + rendered PNG certificate preview
  }

  public render(): void {
    // Static DOM + rendered PNG certificate preview
  }

  public unmount(): void {
    this.unmounted = true;
    if (this.stampTimerId !== null) {
      window.clearTimeout(this.stampTimerId);
      this.stampTimerId = null;
    }
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];

    if (this.previewUrl) {
      URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = null;
    }
    this.pngBlob = null;
    this.rootEl?.remove();
    this.rootEl = null;
  }
}
