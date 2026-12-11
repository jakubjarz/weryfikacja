import type { CaptchaTileId, SliderId, TelemetrySnapshot } from './types';

function createInitialSnapshot(): TelemetrySnapshot {
  return {
    noClickAttempts: 0,
    act1HesitationMs: 0,
    captchaClicks: 0,
    captchaFirstTile: 'inne',
    gyroUsed: false,
    maxTiltDeg: 0,
    firstSlider: 'none',
    minBudgetPct: 100,
    arcadeHonestS: 0,
    hitsTaken: 0,
  };
}

export class TelemetryStore {
  private state: TelemetrySnapshot = createInitialSnapshot();

  public reset(): void {
    const preserveGyro = this.state.gyroUsed;
    this.state = createInitialSnapshot();
    this.state.gyroUsed = preserveGyro;
  }

  public recordNoClickAttempt(): void {
    this.state.noClickAttempts += 1;
  }

  public recordConsentAccepted(hesitationMs: number): void {
    this.state.act1HesitationMs = Math.max(0, Math.round(hesitationMs));
  }

  public recordCaptchaResult(clicks: number, firstTile: CaptchaTileId): void {
    this.state.captchaClicks = Math.max(0, Math.round(clicks));
    this.state.captchaFirstTile = firstTile;
  }

  public recordGyroUsed(used: boolean): void {
    this.state.gyroUsed = used;
  }

  public recordTiltDeg(deg: number): void {
    if (Number.isFinite(deg)) {
      this.state.maxTiltDeg = Math.max(this.state.maxTiltDeg, Math.round(Math.abs(deg)));
    }
  }

  public recordSliderTouched(slider: Exclude<SliderId, 'none'>): void {
    if (this.state.firstSlider === 'none') {
      this.state.firstSlider = slider;
    }
  }

  public recordBudgetPct(budgetPct: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(budgetPct)));
    this.state.minBudgetPct = Math.min(this.state.minBudgetPct, clamped);
  }

  public recordArcadeStats(honestSeconds: number, hitsTaken: number): void {
    this.state.arcadeHonestS = Math.max(0, Number(honestSeconds.toFixed(1)));
    this.state.hitsTaken = Math.max(0, Math.round(hitsTaken));
  }

  public getSnapshot(): TelemetrySnapshot {
    return { ...this.state };
  }
}
