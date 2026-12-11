export interface GravityVector2D {
  gx: number;
  gy: number;
  tiltDeg: number;
}

interface DeviceOrientationConstructorWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied' | 'default'>;
}

/**
 * Gimbal-lock-free projection of Earth's gravity vector (0, 0, -1) into screen/Matter.js 2D axes
 * (+X right, +Y down) from W3C DeviceOrientation Tait-Bryan Z-X'-Y'' angles (beta, gamma).
 *
 * gx = sin(gamma) * cos(beta)
 * gy = sin(beta)
 *
 * Remains completely continuous across vertical portrait hold (beta = 90 deg), avoiding the
 * 180-degree sign flip of naive event.gamma / 90 mapping.
 */
export function projectGravityFromW3C(betaDeg: number, gammaDeg: number): GravityVector2D {
  const betaRad = (betaDeg * Math.PI) / 180;
  const gammaRad = (gammaDeg * Math.PI) / 180;

  const gx = Math.sin(gammaRad) * Math.cos(betaRad);
  const gy = Math.sin(betaRad);

  // Measure lateral/device tilt angle relative to neutral upright or flat hold for telemetry
  const lateralAngleDeg = (Math.asin(Math.max(-1, Math.min(1, gx))) * 180) / Math.PI;
  const tiltDeg = Math.abs(lateralAngleDeg);

  return { gx, gy, tiltDeg };
}

/**
 * Converts physical portrait device pitch (deg, 0=flat, 90=vertical upright, >90=tilted slightly toward user)
 * and lateral roll (deg, +right / -left) into the exact W3C (beta, gamma) Euler angles emitted by browsers.
 * Useful for deterministic testing across the 90-degree vertical gimbal singularity.
 */
export function w3cEulerFromPhysicalPose(
  pitchDeg: number,
  rollDeg: number,
): { beta: number; gamma: number } {
  const pitch = (pitchDeg * Math.PI) / 180;
  const roll = (rollDeg * Math.PI) / 180;

  // Gravity components in device frame (+X right, +Y up screen, +Z out of screen):
  // gx_dev = sin(roll), gy_dev = -sin(pitch)*cos(roll), gz_dev = -cos(pitch)*cos(roll)
  // Matching R^T * [0, 0, -1]^T = [sin(gamma)*cos(beta), -sin(beta), -cos(gamma)*cos(beta)]:
  const sinBeta = Math.sin(pitch) * Math.cos(roll);
  const cosGammaCosBeta = Math.cos(pitch) * Math.cos(roll);
  const sinGammaCosBeta = Math.sin(roll);

  let betaRad = Math.asin(Math.max(-1, Math.min(1, sinBeta)));
  if (cosGammaCosBeta < 0) {
    // Device pitched past 90 deg: W3C wraps beta into (90, 180] (or [-180, -90)) so gamma stays in [-90, 90)
    betaRad = betaRad >= 0 ? Math.PI - betaRad : -Math.PI - betaRad;
  }
  const cosBeta = Math.cos(betaRad);
  const gammaRad =
    Math.abs(cosBeta) > 1e-7
      ? Math.atan2(sinGammaCosBeta / cosBeta, cosGammaCosBeta / cosBeta)
      : 0;

  return {
    beta: (betaRad * 180) / Math.PI,
    gamma: (gammaRad * 180) / Math.PI,
  };
}

export class SensorManager {
  private active = false;
  private hasReceivedSamples = false;
  private smoothedGx = 0;
  private smoothedGy = 1;
  private maxTiltRecordedDeg = 0;
  private readonly emaAlpha = 0.25;
  private readonly deadzoneRad = (3 * Math.PI) / 180;
  private onTiltCallback: ((tiltDeg: number) => void) | null = null;

  private readonly handleOrientation = (event: DeviceOrientationEvent): void => {
    if (event.beta === null || event.gamma === null) {
      return;
    }
    this.hasReceivedSamples = true;
    const { gx, gy, tiltDeg } = projectGravityFromW3C(event.beta, event.gamma);

    const deadzoneSin = Math.sin(this.deadzoneRad);
    const filteredGx = Math.abs(gx) < deadzoneSin ? 0 : gx;

    this.smoothedGx += this.emaAlpha * (filteredGx - this.smoothedGx);
    this.smoothedGy += this.emaAlpha * (gy - this.smoothedGy);

    if (tiltDeg > this.maxTiltRecordedDeg) {
      this.maxTiltRecordedDeg = tiltDeg;
    }
    this.onTiltCallback?.(tiltDeg);
  };

  public get gyroActive(): boolean {
    return this.active && this.hasReceivedSamples;
  }

  public get permissionGranted(): boolean {
    return this.active;
  }

  public setTiltListener(cb: ((tiltDeg: number) => void) | null): void {
    this.onTiltCallback = cb;
  }

  /**
   * Must be invoked synchronously inside a trusted user gesture on HTTPS.
   */
  public async requestPermissionFromGesture(): Promise<boolean> {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return false;
    }

    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationConstructorWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const state = await ctor.requestPermission();
        if (state !== 'granted') {
          return false;
        }
      } catch {
        return false;
      }
    }

    this.startListening();
    return true;
  }

  public startListening(): void {
    if (this.active || typeof window === 'undefined') {
      return;
    }
    this.active = true;
    window.addEventListener('deviceorientation', this.handleOrientation, { passive: true });
  }

  public stopListening(): void {
    if (!this.active || typeof window === 'undefined') {
      return;
    }
    this.active = false;
    window.removeEventListener('deviceorientation', this.handleOrientation);
  }

  public getGravity(): { gx: number; gy: number } {
    if (!this.hasReceivedSamples) {
      return { gx: 0, gy: 1 };
    }
    // Keep slight downward minimum when flat on table so Act 2 blocks still settle naturally
    const mag = Math.hypot(this.smoothedGx, this.smoothedGy);
    if (mag < 0.18) {
      return { gx: this.smoothedGx, gy: 0.45 };
    }
    return {
      gx: this.smoothedGx,
      gy: this.smoothedGy,
    };
  }
}
