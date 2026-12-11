import { assetUrl, type AssetManager } from '../core/AssetManager';
import type { AudioEngine } from '../core/AudioEngine';
import type { HapticManager } from '../core/HapticManager';
import type { TelemetryStore } from '../core/TelemetryStore';
import type {
  ActTransitionPayload,
  CaptchaTileId,
  PhysicsDomSnapshotItem,
  SceneAct,
} from '../core/types';

interface CaptchaTileSpec {
  imageKey: string;
  path: string;
  tileId: CaptchaTileId;
  shortCaption: string;
}

export const CAPTCHA_TILES: readonly CaptchaTileSpec[] = [
  {
    imageKey: 'captcha-01',
    path: 'assets/images/captcha-01.webp',
    tileId: 'pusty_ekspres',
    shortCaption: 'Brak ziaren',
  },
  {
    imageKey: 'captcha-02',
    path: 'assets/images/captcha-02.webp',
    tileId: 'call_15_min',
    shortCaption: 'Call 15 min (pt)',
  },
  {
    imageKey: 'captcha-03',
    path: 'assets/images/captcha-03.webp',
    tileId: 'paragon_warsztat',
    shortCaption: 'Paragon 4 890 zł',
  },
  {
    imageKey: 'captcha-04',
    path: 'assets/images/captcha-04.webp',
    tileId: 'blad_404',
    shortCaption: 'Błąd 404: Spokój',
  },
  {
    imageKey: 'captcha-05',
    path: 'assets/images/captcha-05.webp',
    tileId: 'inne',
    shortCaption: 'Budżet #REF!',
  },
  {
    imageKey: 'captcha-06',
    path: 'assets/images/captcha-06.webp',
    tileId: 'inne',
    shortCaption: 'Podajnik nr 3',
  },
  {
    imageKey: 'captcha-07',
    path: 'assets/images/captcha-07.webp',
    tileId: 'inne',
    shortCaption: 'Zakaz ryby',
  },
  {
    imageKey: 'captcha-08',
    path: 'assets/images/captcha-08.webp',
    tileId: 'inne',
    shortCaption: '1 428 pilnych',
  },
  {
    imageKey: 'captcha-09',
    path: 'assets/images/captcha-09.webp',
    tileId: 'inne',
    shortCaption: 'Parking 16:59',
  },
] as const;

const ESCAPE_MESSAGES: readonly string[] = [
  'Odmowa wymaga załącznika ZG-404 (chwilowo w delegacji).',
  'Przycisk [NIE] przesunięto automatycznie dla dobra procesu.',
  'Wykryto deficyt entuzjazmu proceduralnego. Ponów zgodę.',
  'Opcja odmowy jest obecnie optymalizowana przez dział prawny.',
  'Zgodnie z §4 ust. 2 przycisk [NIE] pełni funkcję dekoracyjną.',
];

export interface Act1Deps {
  assets: AssetManager;
  audio: AudioEngine;
  haptics: HapticManager;
  telemetry: TelemetryStore;
  onComplete: (payload: ActTransitionPayload) => void;
}

export class Act1ConsentCaptcha implements SceneAct {
  public readonly id = 1 as const;
  private readonly deps: Act1Deps;
  private containerEl: HTMLElement | null = null;
  private rootEl: HTMLElement | null = null;
  private cleanupFns: Array<() => void> = [];
  private consentMountedAtMs = 0;
  private noAttempts = 0;
  private readonly selectedIndices = new Set<number>();
  private firstClickedTile: CaptchaTileId | null = null;

  public constructor(deps: Act1Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement): void {
    this.containerEl = container;
    this.noAttempts = 0;
    this.selectedIndices.clear();
    this.firstClickedTile = null;

    const screen = document.createElement('section');
    screen.className = 'act-screen act1-portal';
    screen.id = 'act1-screen';
    container.appendChild(screen);
    this.rootEl = screen;

    this.renderConsentStep();
  }

  public update(_dtMs: number): void {
    // Pure DOM interaction act
  }

  public render(): void {
    // Pure DOM interaction act
  }

  public unmount(): void {
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];
    this.rootEl?.remove();
    this.rootEl = null;
    this.containerEl = null;
  }

  private clearStepListeners(): void {
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];
  }

  private renderConsentStep(): void {
    const screen = this.rootEl;
    if (!screen) {
      return;
    }
    this.clearStepListeners();
    this.consentMountedAtMs = performance.now();

    screen.innerHTML = `
      <header class="act1-gov-header" data-physics-id="gov-header">
        <span class="act1-gov-header-title">WERYFIKACJA ZGODNOŚCI • REGULAMIN</span>
        <span class="act1-gov-step">ETAP 1/2</span>
      </header>

      <div class="act1-card">
        <div>
          <h1 class="act1-clause-title">Oświadczenie o Dobrowolnej Zgodności</h1>
          <div class="act1-clause-box">
            <p>
              <strong>§1.</strong> Użytkownik potwierdza gotowość do zachowania pogody ducha podczas
              spotkań statusowych trwających dłużej niż omawiany projekt.
            </p>
            <p>
              <strong>§2.</strong> Użytkownik zrzeka się roszczeń wobec ekspresu do kawy, arkuszy z błędem
              <code>#REF!</code> oraz zadań oznaczonych jako „NA WCZORAJ”.
            </p>
            <p>
              <strong>§3.</strong> Wyrażenie zgody jest całkowicie dobrowolne i jednocześnie bezwzględnie
              wymagane do przejścia dalej.
            </p>
          </div>
        </div>

        <div id="act1-consent-arena" class="act1-consent-arena">
          <div id="act1-escape-msg" class="act1-escape-status" aria-live="polite"></div>
          <div id="act1-btn-row" class="act1-btn-row">
            <button id="btn-consent-yes" type="button" class="btn-consent-yes">
              [ TAK, ZGADZAM SIĘ ]
            </button>
            <div class="btn-consent-no-slot">
              <button id="btn-consent-no" type="button" class="btn-consent-no">
                [ NIE ]
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const arena = screen.querySelector<HTMLElement>('#act1-consent-arena');
    const escapeMsg = screen.querySelector<HTMLElement>('#act1-escape-msg');
    const yesBtn = screen.querySelector<HTMLButtonElement>('#btn-consent-yes');
    const noBtn = screen.querySelector<HTMLButtonElement>('#btn-consent-no');

    if (!arena || !escapeMsg || !yesBtn || !noBtn) {
      return;
    }

    const unbindYes = this.deps.haptics.bindPrimaryButton(yesBtn, () => {
      const hesitationMs = performance.now() - this.consentMountedAtMs;
      this.deps.telemetry.recordConsentAccepted(hesitationMs);
      this.deps.audio.playSfx('ui-click', { volume: 0.8 });
      this.renderCaptchaStep();
    });
    this.cleanupFns.push(unbindYes);

    let lastEscapeMs = 0;
    const dodgeNoButton = (event: Event): void => {
      if (event.cancelable) {
        event.preventDefault();
      }
      event.stopPropagation();

      const now = performance.now();
      if (now - lastEscapeMs < 75) {
        return;
      }
      lastEscapeMs = now;

      this.noAttempts += 1;
      this.deps.telemetry.recordNoClickAttempt();
      this.deps.haptics.pulse(10);
      this.deps.audio.playSfx('ui-hover-escape', {
        volume: 0.65,
        playbackRate: 0.94 + Math.min(0.3, this.noAttempts * 0.04),
      });

      const msg = ESCAPE_MESSAGES[(this.noAttempts - 1) % ESCAPE_MESSAGES.length];
      escapeMsg.textContent = `${msg} (Próba: ${this.noAttempts}×)`;

      const arenaRect = arena.getBoundingClientRect();
      const yesRect = yesBtn.getBoundingClientRect();
      const btnW = noBtn.offsetWidth || 96;
      const btnH = noBtn.offsetHeight || 44;

      const pad = 6;
      const maxX = Math.max(pad, arenaRect.width - btnW - pad);
      // Reserve top 24px for status message and keep inside arena strictly
      const minY = 26;
      const maxY = Math.max(minY, arenaRect.height - btnH - pad);

      const yesRelLeft = yesRect.left - arenaRect.left - 8;
      const yesRelRight = yesRect.right - arenaRect.left + 8;
      const yesRelTop = yesRect.top - arenaRect.top - 8;
      const yesRelBottom = yesRect.bottom - arenaRect.top + 8;

      let chosenX = pad;
      let chosenY = minY;
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const candidateX = pad + Math.random() * Math.max(1, maxX - pad);
        const candidateY = minY + Math.random() * Math.max(1, maxY - minY);
        const overlapsYes =
          candidateX + btnW > yesRelLeft &&
          candidateX < yesRelRight &&
          candidateY + btnH > yesRelTop &&
          candidateY < yesRelBottom;
        if (!overlapsYes) {
          chosenX = candidateX;
          chosenY = candidateY;
          break;
        }
        chosenX = candidateX;
        chosenY = Math.min(maxY, minY + 4);
      }

      if (!noBtn.classList.contains('is-runaway')) {
        // Move noBtn directly under arena so left/top are strictly arena-relative
        noBtn.classList.add('is-runaway');
        arena.appendChild(noBtn);
      }

      const clampedX = Math.round(Math.max(pad, Math.min(maxX, chosenX)));
      const clampedY = Math.round(Math.max(minY, Math.min(maxY, chosenY)));
      noBtn.style.left = `${clampedX}px`;
      noBtn.style.top = `${clampedY}px`;
    };

    const onTouchStart = (e: TouchEvent): void => dodgeNoButton(e);
    const onPointerEnter = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') {
        dodgeNoButton(e);
      }
    };
    const onClickNo = (e: MouseEvent): void => dodgeNoButton(e);

    noBtn.addEventListener('touchstart', onTouchStart, { passive: false });
    noBtn.addEventListener('pointerenter', onPointerEnter);
    noBtn.addEventListener('click', onClickNo);

    this.cleanupFns.push(() => {
      noBtn.removeEventListener('touchstart', onTouchStart);
      noBtn.removeEventListener('pointerenter', onPointerEnter);
      noBtn.removeEventListener('click', onClickNo);
    });
  }

  private renderCaptchaStep(): void {
    const screen = this.rootEl;
    if (!screen) {
      return;
    }
    this.clearStepListeners();

    const tilesHtml = CAPTCHA_TILES.map(
      (tile, index) => `
        <button
          type="button"
          class="captcha-tile"
          id="captcha-tile-${index + 1}"
          data-tile-index="${index}"
          data-allow-rapid-tap="true"
          aria-pressed="false"
        >
          <img src="${assetUrl(tile.path)}" alt="${tile.shortCaption}" />
          <span class="captcha-tile-label">${tile.shortCaption}</span>
          <span class="captcha-tile-check" aria-hidden="true">✓</span>
        </button>
      `,
    ).join('');

    screen.innerHTML = `
      <header id="act1-top-header" class="act1-gov-header">
        <span class="act1-gov-header-title">TEST KALIBRACJI SPOKOJU</span>
        <span class="act1-gov-step">ETAP 2/2</span>
      </header>

      <div class="act1-card">
        <div id="act1-captcha-banner" class="captcha-banner">
          <div class="captcha-banner-kicker">Weryfikacja percepcji użytkownika:</div>
          <div class="captcha-banner-prompt">
            Wskaż wszystkie obrazy przedstawiające źródło wewnętrznego spokoju
          </div>
        </div>

        <div id="act1-captcha-grid" class="captcha-grid">
          ${tilesHtml}
        </div>

        <div class="captcha-footer">
          <div id="act1-captcha-counter" class="captcha-meta">
            Zaznaczono: 0 / 9<br />Brak poprawnych odpowiedzi? Zweryfikuj.
          </div>
          <button id="btn-captcha-verify" type="button" class="btn-captcha-verify">
            [ ZWERYFIKUJ ]
          </button>
        </div>
      </div>
    `;

    const counterEl = screen.querySelector<HTMLElement>('#act1-captcha-counter');
    const verifyBtn = screen.querySelector<HTMLButtonElement>('#btn-captcha-verify');
    const tileButtons = Array.from(screen.querySelectorAll<HTMLButtonElement>('.captcha-tile'));

    const updateCounter = (): void => {
      if (!counterEl) {
        return;
      }
      const count = this.selectedIndices.size;
      counterEl.innerHTML = `Zaznaczono: ${count} / 9<br />Gotowe do walidacji systemowej`;
    };

    for (const tileBtn of tileButtons) {
      const idx = Number(tileBtn.dataset.tileIndex ?? '0');
      const spec = CAPTCHA_TILES[idx];
      if (!spec) {
        continue;
      }
      const onTileClick = (): void => {
        if (this.firstClickedTile === null) {
          this.firstClickedTile = spec.tileId;
        }
        if (this.selectedIndices.has(idx)) {
          this.selectedIndices.delete(idx);
          tileBtn.classList.remove('is-selected');
          tileBtn.setAttribute('aria-pressed', 'false');
        } else {
          this.selectedIndices.add(idx);
          tileBtn.classList.add('is-selected');
          tileBtn.setAttribute('aria-pressed', 'true');
        }
        this.deps.haptics.pulse(8);
        this.deps.audio.playSfx('captcha-toggle', {
          volume: 0.65,
          playbackRate: this.selectedIndices.has(idx) ? 1.06 : 0.92,
        });
        updateCounter();
      };
      tileBtn.addEventListener('click', onTileClick);
      this.cleanupFns.push(() => tileBtn.removeEventListener('click', onTileClick));
    }

    if (verifyBtn) {
      const unbindVerify = this.deps.haptics.bindPrimaryButton(verifyBtn, () => {
        this.deps.telemetry.recordCaptchaResult(
          this.selectedIndices.size,
          this.firstClickedTile ?? 'inne',
        );
        this.deps.audio.playSfx('captcha-submit', { volume: 0.8 });

        const domSnapshots = this.captureDomRectsForPhysics(tileButtons, verifyBtn);
        this.deps.onComplete({ domSnapshots });
      });
      this.cleanupFns.push(unbindVerify);
    }
  }

  private captureDomRectsForPhysics(
    tileButtons: HTMLButtonElement[],
    verifyBtn: HTMLButtonElement,
  ): PhysicsDomSnapshotItem[] {
    const containerRect = this.containerEl?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
    };
    const items: PhysicsDomSnapshotItem[] = [];

    const toLocalRect = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left - containerRect.left,
        y: r.top - containerRect.top,
        width: Math.max(24, r.width),
        height: Math.max(24, r.height),
      };
    };

    const topHeader = this.rootEl?.querySelector<HTMLElement>('#act1-top-header');
    if (topHeader) {
      items.push({
        id: 'gov-header',
        kind: 'header',
        label: 'TEST KALIBRACJI SPOKOJU • ETAP 2/2',
        rect: toLocalRect(topHeader),
        bgColor: '#0F1D36',
        textColor: '#FFFFFF',
        borderColor: '#213A66',
      });
    }

    const banner = this.rootEl?.querySelector<HTMLElement>('#act1-captcha-banner');
    if (banner) {
      items.push({
        id: 'captcha-banner',
        kind: 'card',
        label: 'Wskaż źródło wewnętrznego spokoju',
        rect: toLocalRect(banner),
        bgColor: '#1D4ED8',
        textColor: '#FFFFFF',
        borderColor: '#1E40AF',
      });
    }

    tileButtons.forEach((btn, idx) => {
      const spec = CAPTCHA_TILES[idx];
      if (!spec) {
        return;
      }
      const isSelected = this.selectedIndices.has(idx);
      items.push({
        id: `tile-${idx + 1}`,
        kind: 'tile',
        label: spec.shortCaption,
        rect: toLocalRect(btn),
        imageKey: spec.imageKey,
        selected: isSelected,
        bgColor: '#E2E8F0',
        textColor: '#FFFFFF',
        borderColor: isSelected ? '#1D4ED8' : '#CBD5E1',
      });
    });

    items.push({
      id: 'verify-btn',
      kind: 'button',
      label: '[ ZWERYFIKUJ ]',
      rect: toLocalRect(verifyBtn),
      bgColor: '#1D4ED8',
      textColor: '#FFFFFF',
      borderColor: '#1E3A8A',
    });

    return items;
  }
}
