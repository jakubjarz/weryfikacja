import type { AssetManager } from '../core/AssetManager';
import type { AudioEngine } from '../core/AudioEngine';
import { configureCanvas2D, releaseCanvas } from '../core/CanvasPool';
import type { HapticManager } from '../core/HapticManager';
import type { TelemetryStore } from '../core/TelemetryStore';
import type { SceneAct, SliderId } from '../core/types';

export type VisualBudgetTier = 'aaa' | 'flat2005' | 'potato';

export const BOSS_DEFEAT_HP = -1000;

export function getVisualBudgetTier(budgetPct: number): VisualBudgetTier {
  if (budgetPct >= 65) {
    return 'aaa';
  }
  if (budgetPct >= 30) {
    return 'flat2005';
  }
  return 'potato';
}

/**
 * Formats the digital office departure clock starting at 17:00 and adding +15 minutes per boss hit.
 */
export function formatWorkdayClock(hitsTaken: number): string {
  const safeHits = Math.max(0, Math.trunc(hitsTaken));
  const totalMinutes = 17 * 60 + safeHits * 15;
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Returns true when the overtime departure clock has passed 09:00 the next morning
 * (09:15 .. 11:45) and turns false again once the clock reaches 12:00.
 */
export function isNextDayOvertimeScreenActive(hitsTaken: number): boolean {
  const safeHits = Math.max(0, Math.trunc(hitsTaken));
  if (safeHits === 0) {
    return false;
  }
  const totalMinutes = 17 * 60 + safeHits * 15;
  const minuteOfDay = totalMinutes % (24 * 60);
  return minuteOfDay > 9 * 60 && minuteOfDay < 12 * 60;
}

/**
 * Generates a scrambled 16-key (4x4) console keypad mixing letters and digits
 * containing all characters of 'admin123' plus decoys, ending with '⌫' and 'OK'.
 */
export function createScrambledAdminKeys(rng: () => number = Math.random): string[] {
  const pool = ['a', 'd', 'm', 'i', 'n', '1', '2', '3', 'r', 'o', 't', 's', '0', '7'];

  for (let attempt = 0; attempt < 8; attempt += 1) {
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    const joined = pool.join('');
    if (!joined.includes('adm') && !joined.includes('123')) {
      break;
    }
  }

  return [...pool, '⌫', 'OK'];
}

interface DeadlineProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  label: string;
  width: number;
  height: number;
  reflected: boolean;
}

interface PlayerPing {
  x: number;
  y: number;
  vy: number;
  manual: boolean;
}

interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  ttl: number;
  color: string;
}

export interface Act4Deps {
  assets: AssetManager;
  audio: AudioEngine;
  haptics: HapticManager;
  telemetry: TelemetryStore;
  onComplete: () => void;
}

const DEADLINE_LABELS: readonly string[] = ['ASAP!', 'PILNE', 'ASAP', 'STATUS?', 'FYI'];

export class Act4ArcadeBoss implements SceneAct {
  public readonly id = 4 as const;
  private readonly deps: Act4Deps;

  private rootEl: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private statusTextEl: HTMLElement | null = null;
  private adminBtnEl: HTMLButtonElement | null = null;
  private clockContainerEl: HTMLElement | null = null;
  private clockTimeEl: HTMLElement | null = null;
  private clockDeltaEl: HTMLElement | null = null;
  private nextDayOverlayEl: HTMLElement | null = null;

  private cssWidth = 390;
  private cssHeight = 844;

  // Live Admin Sliders
  private adminUnlocked = false;
  private adminBlinking = false;
  private sliderEverUsed = false;
  private budgetPct = 100;
  private bossEgoPct = 100;
  private gravityPct = 100; // +100% downward -> -100% upward into boss

  // Combat & Telemetry State
  private elapsedS = 0;
  private honestElapsedS = 0;
  private hitsTaken = 0;
  private playerHitFlash = 0;
  private bossHitFlash = 0;
  private lastManualShotMs = 0;
  private announcedNegativeHp = false;

  private bossHp = 100;
  private bossX = 195;
  private bossY = 165;
  private playerX = 195;
  private playerY = 650;

  private spawnTimerS = 0;
  private autoFireTimerS = 0;
  private projectiles: DeadlineProjectile[] = [];
  private playerPings: PlayerPing[] = [];
  private popups: FloatingPopup[] = [];

  private keypadModalEl: HTMLElement | null = null;
  private slidersDrawerEl: HTMLElement | null = null;
  private enteredCode = '';
  private completed = false;
  private victoryDelayS = 0;
  private bossDefeated = false;

  private cleanupFns: Array<() => void> = [];

  public constructor(deps: Act4Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement): void {
    this.adminUnlocked = false;
    this.adminBlinking = false;
    this.sliderEverUsed = false;
    this.budgetPct = 100;
    this.bossEgoPct = 100;
    this.gravityPct = 100;
    this.elapsedS = 0;
    this.honestElapsedS = 0;
    this.hitsTaken = 0;
    this.bossHp = 100;
    this.announcedNegativeHp = false;
    this.projectiles = [];
    this.playerPings = [];
    this.popups = [];
    this.enteredCode = '';
    this.completed = false;
    this.bossDefeated = false;
    this.victoryDelayS = 0;
    this.lastManualShotMs = 0;

    const rect = container.getBoundingClientRect();
    this.cssWidth = Math.max(320, Math.round(rect.width || window.innerWidth || 390));
    this.cssHeight = Math.max(480, Math.round(rect.height || window.innerHeight || 844));
    this.bossX = this.cssWidth / 2;
    this.bossY = Math.round(this.cssHeight * 0.21);
    this.playerX = this.cssWidth / 2;
    this.playerY = Math.round(this.cssHeight * 0.74);

    const screen = document.createElement('section');
    screen.className = 'act-screen';
    screen.id = 'act4-screen';

    const canvas = document.createElement('canvas');
    canvas.className = 'stage-canvas';
    canvas.id = 'act4-arcade-canvas';
    screen.appendChild(canvas);
    this.canvas = canvas;

    const hud = document.createElement('div');
    hud.className = 'act4-hud-top';
    hud.innerHTML = `
      <div id="act4-status-box" class="act4-status-box">
        BOSS KPI: 100%
      </div>
      <button id="btn-open-admin" type="button" class="btn-admin-tab" data-allow-rapid-tap="true">
        [ PANEL ADMINA ]
      </button>
    `;
    screen.appendChild(hud);

    const nextDayOverlay = document.createElement('div');
    nextDayOverlay.id = 'act4-nextday-overlay';
    nextDayOverlay.className = 'act4-nextday-overlay';
    nextDayOverlay.setAttribute('aria-live', 'assertive');
    nextDayOverlay.innerHTML = `
      <div class="act4-nextday-text">
        Nie wróciłeś do domu, zostajesz kolejny dzień.
      </div>
    `;
    screen.appendChild(nextDayOverlay);

    const clockBar = document.createElement('div');
    clockBar.id = 'act4-overtime-clock';
    clockBar.className = 'act4-overtime-clock';
    clockBar.innerHTML = `
      <span class="act4-clock-caption">KONIEC PRACY:</span>
      <span id="act4-clock-time" class="act4-clock-digits">17:00</span>
      <span id="act4-clock-delta" class="act4-clock-delta"></span>
    `;
    screen.appendChild(clockBar);

    container.appendChild(screen);
    this.rootEl = screen;
    this.statusTextEl = hud.querySelector<HTMLElement>('#act4-status-box');
    this.adminBtnEl = hud.querySelector<HTMLButtonElement>('#btn-open-admin');
    this.nextDayOverlayEl = nextDayOverlay;
    this.clockContainerEl = clockBar;
    this.clockTimeEl = clockBar.querySelector<HTMLElement>('#act4-clock-time');
    this.clockDeltaEl = clockBar.querySelector<HTMLElement>('#act4-clock-delta');

    this.ctx = configureCanvas2D(canvas, this.cssWidth, this.cssHeight).ctx;

    if (this.adminBtnEl) {
      const adminBtn = this.adminBtnEl;
      const onOpenAdmin = (): void => {
        if (this.adminUnlocked || this.bossDefeated) {
          return;
        }
        this.deps.audio.playSfx('ui-click', { volume: 0.75 });
        this.deps.haptics.pulse(12);
        this.openKeypadModal();
      };
      adminBtn.addEventListener('click', onOpenAdmin);
      this.cleanupFns.push(() => adminBtn.removeEventListener('click', onOpenAdmin));
    }

    this.bindArenaInput(canvas);
    this.deps.telemetry.recordBudgetPct(100);
    this.deps.audio.startArcadeDualLoop(100);
  }

  public update(dtMs: number): void {
    if (this.completed) {
      return;
    }
    const dtS = Math.min(0.05, Math.max(0, dtMs / 1000));
    this.elapsedS += dtS;

    if (!this.sliderEverUsed && !this.bossDefeated) {
      this.honestElapsedS += dtS;
    }

    if (this.playerHitFlash > 0) {
      this.playerHitFlash = Math.max(0, this.playerHitFlash - dtS * 3.5);
    }
    if (this.bossHitFlash > 0) {
      this.bossHitFlash = Math.max(0, this.bossHitFlash - dtS * 4.0);
    }

    for (let i = this.popups.length - 1; i >= 0; i -= 1) {
      const p = this.popups[i];
      if (!p) {
        continue;
      }
      p.y -= 28 * dtS;
      p.ttl -= dtS;
      if (p.ttl <= 0) {
        this.popups.splice(i, 1);
      }
    }

    if (this.bossDefeated) {
      this.victoryDelayS += dtS;
      if (this.victoryDelayS >= 0.95 && !this.completed) {
        this.completed = true;
        this.deps.telemetry.recordArcadeStats(this.honestElapsedS, this.hitsTaken);
        this.deps.onComplete();
      }
      return;
    }

    const maxPlayerY = this.adminUnlocked ? this.cssHeight - 256 : this.cssHeight - 96;
    this.playerY = Math.min(maxPlayerY, Math.round(this.cssHeight * 0.74));

    const patrolAmp = this.cssWidth * 0.27 * (0.35 + 0.65 * (this.bossEgoPct / 100));
    const patrolSpeed = 1.25 + (this.budgetPct / 100) * 0.85;
    this.bossX = this.cssWidth / 2 + Math.sin(this.elapsedS * patrolSpeed) * patrolAmp;

    const enragedFactor = this.bossHp < 40 && !this.sliderEverUsed ? 0.72 : 1.0;
    const spawnInterval = (0.38 + (1 - this.bossEgoPct / 100) * 0.55) * enragedFactor;
    this.spawnTimerS += dtS;
    if (this.spawnTimerS >= spawnInterval) {
      this.spawnTimerS = 0;
      this.spawnDeadlineProjectile();
      if (this.bossHp < 40 && this.gravityPct > 0) {
        // Extra projectile in enraged overtime phase
        this.spawnDeadlineProjectile();
      }
    }

    this.autoFireTimerS += dtS;
    const fireRate = this.bossHp <= 0 || this.sliderEverUsed ? 0.24 : 0.36;
    if (this.autoFireTimerS >= fireRate) {
      this.autoFireTimerS = 0;
      this.playerPings.push({
        x: this.playerX,
        y: this.playerY - 18,
        vy: -380,
        manual: false,
      });
    }

    const bossRadius = this.getBossHitRadius();
    const gravScale = this.gravityPct / 100;

    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      if (!proj) {
        continue;
      }
      proj.vy += gravScale * 440 * dtS;
      proj.vy = Math.max(-460, Math.min(460, proj.vy));
      if (gravScale < -0.1) {
        proj.reflected = true;
      }

      proj.x += proj.vx * dtS;
      proj.y += proj.vy * dtS;

      // Reflected projectile hitting Boss
      if (proj.vy < 0 && proj.reflected) {
        const distBoss = Math.hypot(proj.x - this.bossX, proj.y - this.bossY);
        if (distBoss <= bossRadius + 24) {
          this.projectiles.splice(i, 1);
          const baseReflected = 18 + (100 - this.budgetPct) * 0.22;
          const dmg =
            this.bossEgoPct < 15
              ? 340
              : this.bossHp <= 0
                ? baseReflected * 8.5
                : baseReflected;
          this.damageBoss(dmg, `ZWROT: ${proj.label}`);
          continue;
        }
      }

      // Projectile hitting Player -> +15 min on the 17:00 digital clock
      if (proj.vy > 0) {
        const dx = Math.abs(proj.x - this.playerX);
        const dy = Math.abs(proj.y - this.playerY);
        if (dx < proj.width * 0.5 + 18 && dy < proj.height * 0.5 + 16) {
          this.projectiles.splice(i, 1);
          this.hitsTaken += 1;
          this.playerHitFlash = 1;
          this.deps.haptics.pulse(10);
          this.deps.audio.playSfx('hit-02', { volume: 0.48, playbackRate: 0.9 });
          this.popups.push({
            x: this.playerX,
            y: this.playerY - 22,
            text: '+15 MIN NADGODZIN!',
            ttl: 0.9,
            color: '#FB7185',
          });
          this.updateStatusHud(true);
          continue;
        }
      }

      if (proj.y > this.cssHeight + 60 || proj.y < -80 || proj.x < -60 || proj.x > this.cssWidth + 60) {
        this.projectiles.splice(i, 1);
      }
    }

    // Update player counter-pings
    for (let i = this.playerPings.length - 1; i >= 0; i -= 1) {
      const ping = this.playerPings[i];
      if (!ping) {
        continue;
      }
      ping.y += ping.vy * dtS;
      const dist = Math.hypot(ping.x - this.bossX, ping.y - this.bossY);
      if (dist <= Math.max(18, bossRadius)) {
        this.playerPings.splice(i, 1);
        let dmg: number;
        if (this.bossEgoPct < 15) {
          // 3-4 hits punch visibly through negative KPI values (-340% -> -680% -> -1000%)
          dmg = 340;
        } else if (this.sliderEverUsed) {
          const egoWeakness = 1 + ((100 - this.bossEgoPct) / 100) * 14;
          const budgetWeakness = 1 + ((100 - this.budgetPct) / 100) * 10;
          const negScale = this.bossHp <= 0 ? 7.5 : 1.0;
          dmg = 0.85 * egoWeakness * budgetWeakness * negScale;
        } else if (this.bossHp <= 0) {
          // Below 0% without sliders: runaway negative-KPI debt spiral toward -1000%
          dmg = 26 + Math.abs(this.bossHp) * 0.07;
        } else if (this.bossHp >= 40) {
          dmg = ping.manual ? 2.6 : 2.1;
        } else {
          dmg = ping.manual ? 0.85 : 0.6;
        }
        this.damageBoss(dmg, this.bossEgoPct < 15 ? 'KRACH EGO!' : undefined);
        continue;
      }
      if (ping.y < -30) {
        this.playerPings.splice(i, 1);
      }
    }
  }

  public render(): void {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    const tier = getVisualBudgetTier(this.budgetPct);
    const w = this.cssWidth;
    const h = this.cssHeight;

    // 1. Tier-specific Arena Background
    if (tier === 'aaa') {
      const bg = this.deps.assets.tryGetImage('arcade-bg-neon');
      if (bg) {
        ctx.drawImage(bg, 0, 0, w, h);
      } else {
        ctx.fillStyle = '#090D1E';
        ctx.fillRect(0, 0, w, h);
      }
      if (this.playerHitFlash > 0) {
        ctx.fillStyle = `rgba(244, 63, 94, ${this.playerHitFlash * 0.25})`;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (tier === 'flat2005') {
      ctx.fillStyle = '#D4D0C8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0A246A';
      ctx.fillRect(8, 52, w - 16, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 11px Tahoma, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Symulator_Synergii_2005_v1.exe (Tryb Oszczędny)', 14, 67);
      ctx.strokeStyle = '#808080';
      ctx.lineWidth = 2;
      ctx.strokeRect(8, 52, w - 16, h - 64);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#E5E7EB';
      ctx.fillRect(0, 48, w, 24);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 72);
      ctx.lineTo(w, 72);
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.font = '700 11px "Comic Sans MS", cursive, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('bez_tytulu_budzet_0_procent.bmp - Paint', 10, 64);
    }

    // 2. Boss HP / Negative Debt Bar + Boss Sprite
    this.drawBoss(ctx, tier);

    // 3. Projectiles
    for (const proj of this.projectiles) {
      this.drawProjectile(ctx, proj, tier);
    }

    // 4. Player Counter-Pings & Shield Cursor
    this.drawPlayer(ctx, tier);

    // 5. Floating Damage / Overtime Popups
    for (const pop of this.popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.ttl * 1.4));
      ctx.fillStyle = pop.color;
      ctx.font =
        tier === 'potato'
          ? '700 13px "Comic Sans MS", cursive, monospace'
          : '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  public unmount(): void {
    this.deps.audio.stopArcadeDualLoop();
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];

    this.keypadModalEl?.remove();
    this.keypadModalEl = null;
    this.slidersDrawerEl?.remove();
    this.slidersDrawerEl = null;
    this.nextDayOverlayEl = null;
    this.clockContainerEl = null;
    this.clockTimeEl = null;
    this.clockDeltaEl = null;
    this.adminBtnEl = null;

    releaseCanvas(this.canvas);
    this.canvas = null;
    this.ctx = null;
    this.rootEl?.remove();
    this.rootEl = null;
  }

  private getBossScale(): number {
    if (this.bossEgoPct < 15) {
      return 0.045;
    }
    return 0.25 + 0.75 * (this.bossEgoPct / 100);
  }

  private getBossHitRadius(): number {
    if (this.bossEgoPct < 15) {
      return 28;
    }
    return 76 * this.getBossScale();
  }

  private spawnDeadlineProjectile(): void {
    const label = DEADLINE_LABELS[Math.floor(Math.random() * DEADLINE_LABELS.length)] ?? 'ASAP!';
    const spreadX = (Math.random() - 0.5) * 140;
    const gravSign = this.gravityPct >= 0 ? 1 : -1;
    const speedY = (145 + (this.budgetPct / 100) * 85) * gravSign;

    this.projectiles.push({
      x: this.bossX + (Math.random() - 0.5) * 56,
      y: this.bossY + 34 * gravSign,
      vx: spreadX,
      vy: speedY,
      label,
      width: Math.max(54, label.length * 9 + 18),
      height: 24,
      reflected: gravSign < 0,
    });
  }

  public setHitsTakenForTesting(hits: number): void {
    this.hitsTaken = Math.max(0, Math.trunc(hits));
    this.updateStatusHud(true);
  }

  private damageBoss(amount: number, popupText?: string): void {
    if (this.bossDefeated) {
      return;
    }
    const prevHp = this.bossHp;
    this.bossHp = Math.max(BOSS_DEFEAT_HP, this.bossHp - amount);
    this.bossHitFlash = 1;

    // Activate [ PANEL ADMINA ] blinking as soon as Boss HP drops strictly below 40%!
    if (prevHp >= 40 && this.bossHp < 40 && !this.adminUnlocked && !this.adminBlinking) {
      this.adminBlinking = true;
      this.adminBtnEl?.classList.add('is-blinking');
      this.deps.audio.playSfx('keypad-beep', { volume: 0.6, playbackRate: 1.15 });
    }

    // Announce entry into negative Boss power (0% -> -1000%)
    if (this.bossHp < 0 && !this.announcedNegativeHp) {
      this.announcedNegativeHp = true;
      this.popups.push({
        x: this.cssWidth / 2,
        y: this.bossY - 36,
        text: 'UJEMNA MOC BOSSA (DO -1000%)!',
        ttl: 1.3,
        color: '#FB7185',
      });
    }

    if (amount >= 4) {
      this.deps.audio.playSfx('boss-hit', {
        volume: 0.55,
        playbackRate: 0.92 + Math.random() * 0.2,
      });
    }
    if (popupText) {
      this.popups.push({
        x: this.bossX + (Math.random() - 0.5) * 40,
        y: this.bossY - 22,
        text: popupText,
        ttl: 0.85,
        color: this.budgetPct < 30 ? '#B91C1C' : '#FDE047',
      });
    }

    this.updateStatusHud(false);

    if (this.bossHp <= BOSS_DEFEAT_HP) {
      this.bossHp = BOSS_DEFEAT_HP;
      this.bossDefeated = true;
      this.projectiles = [];
      this.deps.haptics.pulse([25, 40, 35]);
      this.deps.audio.playSfx('boss-hit', { volume: 0.85, playbackRate: 0.72 });
      this.popups.push({
        x: this.cssWidth / 2,
        y: this.bossY,
        text: 'BANKRUCTWO BOSSA (-1000%)!',
        ttl: 1.25,
        color: this.budgetPct < 30 ? '#15803D' : '#4ADE80',
      });
      this.updateStatusHud(false);
    }
  }

  private updateStatusHud(clockIncremented: boolean): void {
    if (this.statusTextEl) {
      const hpDisplay = this.bossHp >= 0 ? Math.ceil(this.bossHp) : Math.floor(this.bossHp);
      this.statusTextEl.textContent = `BOSS KPI: ${hpDisplay}%`;
      this.statusTextEl.style.color = hpDisplay < 0 ? '#FDA4AF' : '#FFFFFF';
    }
    if (this.clockTimeEl) {
      this.clockTimeEl.textContent = formatWorkdayClock(this.hitsTaken);
      if (this.hitsTaken > 0) {
        this.clockTimeEl.classList.add('is-overtime');
      }
    }
    if (this.clockDeltaEl && this.hitsTaken > 0) {
      this.clockDeltaEl.textContent = `(+${this.hitsTaken * 15} min)`;
    }
    if (clockIncremented && this.clockContainerEl) {
      this.clockContainerEl.classList.remove('is-hit-bump');
      void this.clockContainerEl.offsetWidth;
      this.clockContainerEl.classList.add('is-hit-bump');
    }
    if (this.nextDayOverlayEl) {
      const showNextDay = isNextDayOvertimeScreenActive(this.hitsTaken);
      this.nextDayOverlayEl.classList.toggle('is-visible', showNextDay);
    }
  }

  private drawBoss(ctx: CanvasRenderingContext2D, tier: VisualBudgetTier): void {
    const scale = this.getBossScale();
    const isNegative = this.bossHp < 0;
    const hpRatio = isNegative
      ? Math.max(0, Math.min(1, Math.abs(this.bossHp) / Math.abs(BOSS_DEFEAT_HP)))
      : Math.max(0, Math.min(1, this.bossHp / 100));
    const barW = Math.min(260, this.cssWidth - 64);
    const barX = (this.cssWidth - barW) / 2;
    const barY = 82;

    // HP / Negative Power Bar
    ctx.save();
    if (tier === 'aaa') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(barX, barY, barW, 12);
      ctx.fillStyle = isNegative ? '#EF4444' : '#F538A0';
      if (isNegative) {
        const fillW = (barW - 2) * hpRatio;
        ctx.fillRect(barX + barW - 1 - fillW, barY + 1, fillW, 10);
      } else {
        ctx.fillRect(barX + 1, barY + 1, (barW - 2) * hpRatio, 10);
      }
      ctx.strokeStyle = isNegative ? '#FCA5A5' : '#12B5CB';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(barX, barY, barW, 12);
    } else if (tier === 'flat2005') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(barX, barY, barW, 12);
      ctx.fillStyle = isNegative ? '#B91C1C' : '#0A246A';
      ctx.fillRect(barX + 1, barY + 1, (barW - 2) * hpRatio, 10);
      ctx.strokeStyle = '#404040';
      ctx.strokeRect(barX, barY, barW, 12);
    } else {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.strokeRect(barX, barY, barW, 12);
      ctx.fillStyle = isNegative ? '#7F1D1D' : '#DC2626';
      ctx.fillRect(barX + 2, barY + 2, Math.max(0, (barW - 4) * hpRatio), 8);
    }

    if (isNegative) {
      ctx.fillStyle = tier === 'potato' ? '#B91C1C' : '#FDA4AF';
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`MOC UJEMNA: ${Math.floor(this.bossHp)}% / -1000%`, this.cssWidth / 2, barY + 24);
    }

    if (this.bossDefeated) {
      ctx.restore();
      return;
    }

    if (this.bossEgoPct < 15) {
      ctx.fillStyle = tier === 'potato' ? '#111827' : '#FDE047';
      ctx.beginPath();
      ctx.arc(this.bossX, this.bossY, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('• mikro-ego (dobij do -1000%) •', this.bossX, this.bossY - 16);
      ctx.restore();
      return;
    }

    ctx.translate(this.bossX, this.bossY);
    if (this.bossHitFlash > 0) {
      ctx.scale(1 + this.bossHitFlash * 0.06, 1 - this.bossHitFlash * 0.06);
    }

    if (tier === 'aaa') {
      const size = 182 * scale;
      const grad = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 0.62);
      grad.addColorStop(0, 'rgba(245, 56, 160, 0.38)');
      grad.addColorStop(0.6, 'rgba(18, 181, 203, 0.18)');
      grad.addColorStop(1, 'rgba(18, 181, 203, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.62, 0, Math.PI * 2);
      ctx.fill();

      const bossImg = this.deps.assets.tryGetImage('boss-aaa');
      if (bossImg) {
        ctx.drawImage(bossImg, -size / 2, -size / 2, size, size);
      }
    } else if (tier === 'flat2005') {
      const wBox = 148 * scale;
      const hBox = 112 * scale;
      ctx.fillStyle = '#ECE9D8';
      ctx.fillRect(-wBox / 2, -hBox / 2, wBox, hBox);
      ctx.strokeStyle = '#404040';
      ctx.lineWidth = 2;
      ctx.strokeRect(-wBox / 2, -hBox / 2, wBox, hBox);
      ctx.fillStyle = '#0A246A';
      ctx.fillRect(-wBox / 2 + 3, -hBox / 2 + 3, wBox - 6, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10px Tahoma, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DYREKTOR_KPI.EXE', 0, -hBox / 2 + 15, wBox - 8);
      ctx.fillStyle = '#111827';
      ctx.font = '700 11px Tahoma, sans-serif';
      ctx.fillText('[ Brak budżetu na tekstury 3D ]', 0, 10, wBox - 12);
    } else {
      const size = 152 * scale;
      const potImg = this.deps.assets.tryGetImage('boss-potato');
      if (potImg) {
        ctx.drawImage(potImg, -size / 2, -size / 2, size, size);
      } else {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.strokeRect(-size / 2, -size / 2, size, size);
      }
    }

    ctx.restore();
  }

  private drawProjectile(
    ctx: CanvasRenderingContext2D,
    proj: DeadlineProjectile,
    tier: VisualBudgetTier,
  ): void {
    const hw = proj.width / 2;
    const hh = proj.height / 2;
    ctx.save();
    ctx.translate(proj.x, proj.y);

    if (tier === 'aaa') {
      ctx.fillStyle = proj.reflected ? 'rgba(18, 181, 203, 0.9)' : 'rgba(245, 56, 160, 0.9)';
      ctx.fillRect(-hw, -hh, proj.width, proj.height);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-hw, -hh, proj.width, proj.height);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    } else if (tier === 'flat2005') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-hw, -hh, proj.width, proj.height);
      ctx.strokeStyle = '#404040';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-hw, -hh, proj.width, proj.height);
      ctx.fillStyle = '#111827';
      ctx.font = '700 10px Tahoma, sans-serif';
    } else {
      ctx.fillStyle = '#FEF9C3';
      ctx.fillRect(-hw, -hh, proj.width, proj.height);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.strokeRect(-hw, -hh, proj.width, proj.height);
      ctx.fillStyle = '#DC2626';
      ctx.font = '700 11px "Comic Sans MS", cursive, monospace';
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(proj.label, 0, 1);
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, tier: VisualBudgetTier): void {
    for (const ping of this.playerPings) {
      ctx.fillStyle = tier === 'potato' ? '#000000' : tier === 'flat2005' ? '#0A246A' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(ping.x, ping.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(this.playerX, this.playerY);
    if (tier === 'aaa') {
      ctx.fillStyle = '#12B5CB';
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(18, 12);
      ctx.lineTo(0, 6);
      ctx.lineTo(-18, 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (tier === 'flat2005') {
      ctx.fillStyle = '#ECE9D8';
      ctx.fillRect(-24, -10, 48, 20);
      ctx.strokeStyle = '#0A246A';
      ctx.lineWidth = 2;
      ctx.strokeRect(-24, -10, 48, 20);
      ctx.fillStyle = '#000000';
      ctx.font = '700 9px Tahoma, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('USER', 0, 1);
    } else {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '700 10px monospace';
      ctx.fillStyle = '#000000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('JA', 0, 1);
    }
    ctx.restore();
  }

  private bindArenaInput(canvas: HTMLCanvasElement): void {
    let dragging = false;

    const updatePlayerFromEvent = (e: PointerEvent, isInitialTap: boolean): void => {
      const r = canvas.getBoundingClientRect();
      const lx = e.clientX - r.left;
      const ly = e.clientY - r.top;

      if (isInitialTap) {
        const distToBoss = Math.hypot(lx - this.bossX, ly - this.bossY);
        if (this.bossEgoPct < 15 && distToBoss <= this.getBossHitRadius() + 45) {
          this.damageBoss(350, 'KRACH EGO!');
          return;
        }
        const now = performance.now();
        if (now - this.lastManualShotMs >= 100) {
          this.lastManualShotMs = now;
          this.playerPings.push({
            x: Math.max(24, Math.min(this.cssWidth - 24, lx)),
            y: this.playerY - 16,
            vy: -430,
            manual: true,
          });
        }
      }

      this.playerX = Math.max(24, Math.min(this.cssWidth - 24, lx));
    };

    const onDown = (e: PointerEvent): void => {
      dragging = true;
      updatePlayerFromEvent(e, true);
    };
    const onMove = (e: PointerEvent): void => {
      if (!dragging) {
        return;
      }
      updatePlayerFromEvent(e, false);
    };
    const onUp = (): void => {
      dragging = false;
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    this.cleanupFns.push(() => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    });
  }

  private openKeypadModal(): void {
    if (this.keypadModalEl || !this.rootEl) {
      return;
    }
    this.enteredCode = '';

    const modal = document.createElement('div');
    modal.className = 'admin-keypad-modal';
    modal.id = 'admin-keypad-modal';

    const keys = createScrambledAdminKeys();
    const keysHtml = keys
      .map(
        (k) => `
        <button
          type="button"
          class="btn-admin-key"
          data-key="${k}"
          data-allow-rapid-tap="true"
        >${k}</button>
      `,
      )
      .join('');

    modal.innerHTML = `
      <div class="admin-keypad-card" role="dialog" aria-label="Autoryzacja Panelu Admina">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-family:var(--font-mono);font-size:12px;letter-spacing:0.06em;">
            AUTORYZACJA ROOT / ADMIN
          </strong>
          <button
            id="btn-close-keypad"
            type="button"
            class="btn-admin-key"
            style="min-height:28px;padding:2px 9px;font-size:12px;"
          >✕</button>
        </div>

        <div id="admin-code-display" class="admin-code-screen">_ _ _ _ _ _ _ _</div>

        <div class="admin-keys-grid">
          ${keysHtml}
        </div>
      </div>
    `;

    this.rootEl.appendChild(modal);
    this.keypadModalEl = modal;

    const codeDisplay = modal.querySelector<HTMLElement>('#admin-code-display');
    const updateCodeDisplay = (errorMsg?: string): void => {
      if (!codeDisplay) {
        return;
      }
      if (errorMsg) {
        codeDisplay.style.color = '#F87171';
        codeDisplay.textContent = errorMsg;
        return;
      }
      codeDisplay.style.color = '#38BDF8';
      codeDisplay.textContent = this.enteredCode.length > 0 ? this.enteredCode : '_ _ _ _ _ _ _ _';
    };

    const tryUnlock = (): void => {
      if (this.enteredCode.toLowerCase() === 'admin123') {
        this.deps.audio.playSfx('captcha-submit', { volume: 0.85 });
        this.deps.haptics.pulse([15, 30, 15]);
        this.closeKeypadModal();
        this.unlockAdminSliders();
      } else {
        this.deps.audio.playSfx('ui-hover-escape', { volume: 0.65, playbackRate: 0.8 });
        this.enteredCode = '';
        updateCodeDisplay('ODMOWA DOSTĘPU');
      }
    };

    modal.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.key ?? '';
        this.deps.audio.playSfx('keypad-beep', { volume: 0.55 });
        this.deps.haptics.pulse(8);

        if (key === '⌫') {
          this.enteredCode = this.enteredCode.slice(0, -1);
          updateCodeDisplay();
          return;
        }
        if (key === 'OK') {
          tryUnlock();
          return;
        }
        if (this.enteredCode.length < 10) {
          this.enteredCode += key;
          updateCodeDisplay();
          if (this.enteredCode.toLowerCase() === 'admin123') {
            tryUnlock();
          }
        }
      });
    });

    modal.querySelector<HTMLButtonElement>('#btn-close-keypad')?.addEventListener('click', () => {
      this.deps.audio.playSfx('ui-click', { volume: 0.5 });
      this.closeKeypadModal();
    });
  }

  private closeKeypadModal(): void {
    this.keypadModalEl?.remove();
    this.keypadModalEl = null;
  }

  private unlockAdminSliders(): void {
    if (this.adminUnlocked || !this.rootEl) {
      return;
    }
    this.adminUnlocked = true;

    if (this.adminBtnEl) {
      this.adminBtnEl.textContent = '✓ TRYB ADMINA';
      this.adminBtnEl.classList.remove('is-blinking');
      this.adminBtnEl.classList.add('is-unlocked');
    }

    this.clockContainerEl?.classList.add('is-above-drawer');

    const drawer = document.createElement('div');
    drawer.className = 'admin-sliders-drawer';
    drawer.id = 'admin-sliders-drawer';
    drawer.innerHTML = `
      <div class="admin-slider-row">
        <div class="admin-slider-label">
          <span>1. BUDŻET PRODUKCJI</span>
          <span id="lbl-slider-budget">100% (AAA Neon)</span>
        </div>
        <div id="slider-budget" class="custom-slider-track" role="slider" aria-label="Budżet produkcji" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
          <div class="custom-slider-rail"><div class="custom-slider-fill" style="width:100%"></div></div>
          <div class="custom-slider-thumb" style="left:100%"></div>
        </div>
      </div>

      <div class="admin-slider-row">
        <div class="admin-slider-label">
          <span>2. EGO BOSSA</span>
          <span id="lbl-slider-ego">100%</span>
        </div>
        <div id="slider-boss-ego" class="custom-slider-track" role="slider" aria-label="Ego Bossa" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
          <div class="custom-slider-rail"><div class="custom-slider-fill" style="width:100%"></div></div>
          <div class="custom-slider-thumb" style="left:100%"></div>
        </div>
      </div>

      <div class="admin-slider-row">
        <div class="admin-slider-label">
          <span>3. GRAWITACJA POCISKÓW</span>
          <span id="lbl-slider-gravity">+100% (W dół)</span>
        </div>
        <div id="slider-gravity" class="custom-slider-track" role="slider" aria-label="Grawitacja pocisków" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="100">
          <div class="custom-slider-rail"><div class="custom-slider-fill" style="width:100%"></div></div>
          <div class="custom-slider-thumb" style="left:100%"></div>
        </div>
      </div>
    `;

    this.rootEl.appendChild(drawer);
    this.slidersDrawerEl = drawer;

    this.bindCustomSlider(
      drawer.querySelector<HTMLElement>('#slider-budget'),
      'budget',
      0,
      100,
      100,
      (val) => {
        this.budgetPct = Math.round(val);
        this.deps.telemetry.recordBudgetPct(this.budgetPct);
        this.deps.audio.updateArcadeBudget(this.budgetPct);
        const tier = getVisualBudgetTier(this.budgetPct);
        const tierLabel =
          tier === 'aaa' ? 'AAA Neon' : tier === 'flat2005' ? 'Flat 2005' : 'MS Paint Ziemniak';
        const lbl = drawer.querySelector<HTMLElement>('#lbl-slider-budget');
        if (lbl) {
          lbl.textContent = `${this.budgetPct}% (${tierLabel})`;
        }
      },
    );

    this.bindCustomSlider(
      drawer.querySelector<HTMLElement>('#slider-boss-ego'),
      'boss_ego',
      0,
      100,
      100,
      (val) => {
        this.bossEgoPct = Math.round(val);
        const lbl = drawer.querySelector<HTMLElement>('#lbl-slider-ego');
        if (lbl) {
          lbl.textContent =
            this.bossEgoPct < 15 ? `${this.bossEgoPct}% (mikro-ego!)` : `${this.bossEgoPct}%`;
        }
      },
    );

    this.bindCustomSlider(
      drawer.querySelector<HTMLElement>('#slider-gravity'),
      'gravity',
      -100,
      100,
      100,
      (val) => {
        this.gravityPct = Math.round(val);
        const lbl = drawer.querySelector<HTMLElement>('#lbl-slider-gravity');
        if (lbl) {
          const dir = this.gravityPct < 0 ? 'W BOSSA ↑' : 'W dół ↓';
          const sign = this.gravityPct > 0 ? '+' : '';
          lbl.textContent = `${sign}${this.gravityPct}% (${dir})`;
        }
      },
    );
  }

  private bindCustomSlider(
    trackEl: HTMLElement | null,
    sliderId: Exclude<SliderId, 'none'>,
    min: number,
    max: number,
    initial: number,
    onChange: (value: number) => void,
  ): void {
    if (!trackEl) {
      return;
    }
    const fillEl = trackEl.querySelector<HTMLElement>('.custom-slider-fill');
    const thumbEl = trackEl.querySelector<HTMLElement>('.custom-slider-thumb');
    let lastTickQuantized = Math.round(initial / 8);
    let active = false;

    const applyRatio = (ratio: number): void => {
      const clampedRatio = Math.max(0, Math.min(1, ratio));
      const val = min + clampedRatio * (max - min);
      const pctStr = `${(clampedRatio * 100).toFixed(1)}%`;
      if (fillEl) {
        fillEl.style.width = pctStr;
      }
      if (thumbEl) {
        thumbEl.style.left = pctStr;
      }
      trackEl.setAttribute('aria-valuenow', String(Math.round(val)));

      if (!this.sliderEverUsed) {
        this.sliderEverUsed = true;
      }
      this.deps.telemetry.recordSliderTouched(sliderId);

      const q = Math.round(val / 8);
      if (q !== lastTickQuantized) {
        lastTickQuantized = q;
        this.deps.audio.playSfx('slider-tick', { volume: 0.35 });
      }
      onChange(val);
    };

    const updateFromPointer = (e: PointerEvent): void => {
      const r = trackEl.getBoundingClientRect();
      if (r.width <= 0) {
        return;
      }
      applyRatio((e.clientX - r.left) / r.width);
    };

    const onDown = (e: PointerEvent): void => {
      active = true;
      trackEl.setPointerCapture?.(e.pointerId);
      updateFromPointer(e);
    };
    const onMove = (e: PointerEvent): void => {
      if (!active) {
        return;
      }
      updateFromPointer(e);
    };
    const onUp = (): void => {
      active = false;
    };

    trackEl.addEventListener('pointerdown', onDown);
    trackEl.addEventListener('pointermove', onMove);
    trackEl.addEventListener('pointerup', onUp);
    trackEl.addEventListener('pointercancel', onUp);

    this.cleanupFns.push(() => {
      trackEl.removeEventListener('pointerdown', onDown);
      trackEl.removeEventListener('pointermove', onMove);
      trackEl.removeEventListener('pointerup', onUp);
      trackEl.removeEventListener('pointercancel', onUp);
    });
  }
}
