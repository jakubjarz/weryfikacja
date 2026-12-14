import Matter from 'matter-js';
import type { AssetManager } from '../core/AssetManager';
import type { AudioEngine } from '../core/AudioEngine';
import { configureCanvas2D, releaseCanvas } from '../core/CanvasPool';
import type { HapticManager } from '../core/HapticManager';
import type { SensorManager } from '../core/SensorManager';
import type { TelemetryStore } from '../core/TelemetryStore';
import type {
  ActTransitionPayload,
  PhysicsDomSnapshotItem,
  SceneAct,
} from '../core/types';
import { CAPTCHA_TILES } from './Act1ConsentCaptcha';

const FIXED_DT_MS = 1000 / 60;
const MAX_DELTA_MS = 50;
const MAX_SUBSTEPS = 3;
const WALL_THICKNESS = 100;
export const ACT2_AUTO_ADVANCE_SECONDS = 30;

interface RigidUiItem {
  body: Matter.Body;
  spec: PhysicsDomSnapshotItem;
}

export interface Act2Deps {
  assets: AssetManager;
  audio: AudioEngine;
  sensors: SensorManager;
  haptics: HapticManager;
  telemetry: TelemetryStore;
  onComplete: (payload: ActTransitionPayload) => void;
}

export class Act2PhysicsCollapse implements SceneAct {
  public readonly id = 2 as const;
  private readonly deps: Act2Deps;

  private containerEl: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cssWidth = 390;
  private cssHeight = 844;

  private engine: Matter.Engine | null = null;
  private items: RigidUiItem[] = [];
  private walls: Matter.Body[] = [];

  private accumulatorMs = 0;
  private elapsedS = 0;
  private lastCollisionSfxMs = 0;

  private draggedBody: Matter.Body | null = null;
  private pointerPos = { x: 0, y: 0 };
  private isPointerDown = false;
  private pointerStart = { x: 0, y: 0 };
  private syntheticGravity = { gx: 0, gy: 1 };

  private breakerRect = { x: 75, y: 260, width: 240, height: 84 };
  private breakerReady = false;
  private completed = false;
  private handedOffCanvas = false;

  private cleanupFns: Array<() => void> = [];

  public constructor(deps: Act2Deps) {
    this.deps = deps;
  }

  public mount(container: HTMLElement, payload?: ActTransitionPayload): void {
    this.containerEl = container;
    this.accumulatorMs = 0;
    this.elapsedS = 0;
    this.completed = false;
    this.handedOffCanvas = false;
    this.breakerReady = false;
    this.syntheticGravity = { gx: 0, gy: 1 };

    const rect = container.getBoundingClientRect();
    this.cssWidth = Math.max(320, Math.round(rect.width || window.innerWidth || 390));
    this.cssHeight = Math.max(480, Math.round(rect.height || window.innerHeight || 844));

    const bw = Math.min(256, this.cssWidth - 56);
    const bh = 86;
    this.breakerRect = {
      x: Math.round((this.cssWidth - bw) / 2),
      y: Math.round(this.cssHeight * 0.34),
      width: bw,
      height: bh,
    };

    const canvas = document.createElement('canvas');
    canvas.className = 'stage-canvas';
    canvas.id = 'act2-physics-canvas';
    container.appendChild(canvas);
    this.canvas = canvas;

    const configured = configureCanvas2D(canvas, this.cssWidth, this.cssHeight);
    this.ctx = configured.ctx;

    this.deps.sensors.setTiltListener((tiltDeg) => {
      this.deps.telemetry.recordTiltDeg(tiltDeg);
    });

    const snapshots =
      payload?.domSnapshots && payload.domSnapshots.length > 0
        ? payload.domSnapshots
        : this.buildFallbackSnapshots();

    this.initPhysicsWorld(snapshots);
    this.bindPointerInteractions(canvas);

    this.deps.audio.playSfx('alarm-collapse', { volume: 0.72 });
    this.deps.audio.startModemTiltLoop();
    this.deps.haptics.pulse([20, 40, 25]);
  }

  public update(dtMs: number): void {
    if (this.completed || !this.engine) {
      return;
    }

    const clampedDt = Math.min(MAX_DELTA_MS, Math.max(0, dtMs));
    this.elapsedS += clampedDt / 1000;
    if (this.elapsedS >= 1.1) {
      this.breakerReady = true;
    }

    // Update gravity from W3C gimbal-lock-free gyroscope or touch tilt fallback,
    // and drive 90s dial-up modem volume proportionally to sideways tilt!
    let lateralGx = 0;
    if (this.deps.sensors.gyroActive) {
      const { gx, gy } = this.deps.sensors.getGravity();
      this.engine.gravity.x = gx * 1.15;
      this.engine.gravity.y = gy * 1.15;
      lateralGx = gx;
    } else {
      this.engine.gravity.x = this.syntheticGravity.gx;
      this.engine.gravity.y = this.syntheticGravity.gy;
      lateralGx = this.syntheticGravity.gx;
    }
    this.deps.audio.updateModemTilt(lateralGx);

    // Soft spring pull if user is dragging a collapsed UI block with finger/mouse
    if (this.draggedBody && this.isPointerDown) {
      const dx = this.pointerPos.x - this.draggedBody.position.x;
      const dy = this.pointerPos.y - this.draggedBody.position.y;
      Matter.Body.setVelocity(this.draggedBody, {
        x: Math.max(-18, Math.min(18, dx * 0.24)),
        y: Math.max(-18, Math.min(18, dy * 0.24)),
      });
    }

    this.accumulatorMs += clampedDt;
    let steps = 0;
    while (this.accumulatorMs >= FIXED_DT_MS && steps < MAX_SUBSTEPS) {
      Matter.Engine.update(this.engine, FIXED_DT_MS);
      this.accumulatorMs -= FIXED_DT_MS;
      steps += 1;
    }
    if (steps === MAX_SUBSTEPS && this.accumulatorMs > FIXED_DT_MS) {
      this.accumulatorMs = 0;
    }

    // Auto-advance after 30 seconds of tactile physics play if user hasn't tapped the breaker
    if (this.elapsedS >= ACT2_AUTO_ADVANCE_SECONDS) {
      this.triggerHandoffToAct3();
    }
  }

  public render(): void {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const w = this.cssWidth;
    const h = this.cssHeight;

    // Sterile portal underlay torn open to dark institutional chassis underneath
    ctx.fillStyle = '#0B1528';
    ctx.fillRect(0, 0, w, h);

    // Subtle diagnostic grid lines on chassis backplate
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    const step = 28;
    ctx.beginPath();
    for (let x = 0; x <= w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Top Error 500 diagnostic banner drawn directly on Canvas (preserved 1:1 into Act 3 CRT!)
    ctx.fillStyle = '#1E1B2E';
    ctx.fillRect(12, 14, w - 24, 46);
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(12, 14, w - 24, 46);

    ctx.fillStyle = '#FCA5A5';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('BŁĄD KRYTYCZNY 500: UTRATA GRAWITACJI DOM', 22, 30);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const hintText = this.deps.sensors.gyroActive
      ? 'Przechyl telefon lub odkop wyłącznik awaryjny'
      : 'Przesuń kafelki palcem i naciśnij wyłącznik awaryjny';
    ctx.fillText(hintText, 22, 47);

    // Emergency Breaker Panel mounted on the backplate underneath the collapsed CAPTCHA tiles
    this.drawEmergencyBreaker(ctx);

    // Draw all rigid-body UI blocks (headers, CAPTCHA 512x512 tiles, buttons)
    for (const item of this.items) {
      this.drawRigidUiBody(ctx, item);
    }
  }

  public unmount(): void {
    this.deps.audio.stopModemTiltLoop();
    this.deps.sensors.setTiltListener(null);
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];

    if (this.engine) {
      Matter.Events.off(this.engine, 'collisionStart', this.handleCollision);
      Matter.World.clear(this.engine.world, false);
      Matter.Engine.clear(this.engine);
      this.engine = null;
    }
    this.items = [];
    this.walls = [];

    // If we did NOT hand off act2Canvas to Act 3 (e.g., dev jump), release it immediately.
    // During normal Act 2 -> Act 3 transition, Act 3 owns and calls releaseCanvas() after CRT shutdown!
    if (!this.handedOffCanvas && this.canvas) {
      releaseCanvas(this.canvas);
    } else if (this.canvas?.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
    this.canvas = null;
    this.ctx = null;
    this.containerEl = null;
  }

  private readonly handleCollision = (
    event: Matter.IEventCollision<Matter.Engine>,
  ): void => {
    const now = performance.now();
    if (now - this.lastCollisionSfxMs < 60) {
      return;
    }

    let maxSpeed = 0;
    for (const pair of event.pairs) {
      const rvx = pair.bodyA.velocity.x - pair.bodyB.velocity.x;
      const rvy = pair.bodyA.velocity.y - pair.bodyB.velocity.y;
      const speed = Math.hypot(rvx, rvy);
      if (speed > maxSpeed) {
        maxSpeed = speed;
      }
    }

    if (maxSpeed < 2.1) {
      return;
    }

    this.lastCollisionSfxMs = now;
    const variants = ['hit-01', 'hit-02', 'hit-03'] as const;
    const chosen = variants[Math.floor(Math.random() * variants.length)];
    const vol = Math.min(0.62, 0.14 + maxSpeed * 0.035);
    const rate = 0.88 + Math.random() * 0.26;
    this.deps.audio.playSfx(chosen, { volume: vol, playbackRate: rate });
  };

  private initPhysicsWorld(snapshots: PhysicsDomSnapshotItem[]): void {
    const engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.05, scale: 0.0011 },
    });
    this.engine = engine;

    const w = this.cssWidth;
    const h = this.cssHeight;
    const t = WALL_THICKNESS;

    this.walls = [
      Matter.Bodies.rectangle(w / 2, h + t / 2 - 2, w + t * 2, t, {
        isStatic: true,
        restitution: 0.35,
        friction: 0.55,
      }),
      Matter.Bodies.rectangle(-t / 2 + 2, h / 2, t, h * 2, {
        isStatic: true,
        restitution: 0.4,
      }),
      Matter.Bodies.rectangle(w + t / 2 - 2, h / 2, t, h * 2, {
        isStatic: true,
        restitution: 0.4,
      }),
      Matter.Bodies.rectangle(w / 2, -t / 2 + 2, w + t * 2, t, {
        isStatic: true,
        restitution: 0.35,
      }),
    ];

    this.items = snapshots.map((spec, idx) => {
      const cx = spec.rect.x + spec.rect.width / 2;
      const cy = spec.rect.y + spec.rect.height / 2;
      const body = Matter.Bodies.rectangle(cx, cy, spec.rect.width, spec.rect.height, {
        restitution: 0.42,
        friction: 0.32,
        frictionAir: 0.011,
        chamfer: { radius: 4 },
      });

      // Slight lateral shear & spin so the grid buckles dramatically instead of stacking stiffly
      const kickX = ((idx % 3) - 1) * 1.9 + (Math.random() - 0.5) * 1.4;
      const spin = ((idx % 2 === 0 ? 1 : -1) * (0.018 + Math.random() * 0.025));
      Matter.Body.setVelocity(body, { x: kickX, y: 0.8 + (idx % 3) * 0.5 });
      Matter.Body.setAngularVelocity(body, spin);

      return { body, spec };
    });

    Matter.Composite.add(engine.world, [
      ...this.walls,
      ...this.items.map((it) => it.body),
    ]);

    Matter.Events.on(engine, 'collisionStart', this.handleCollision);
  }

  private bindPointerInteractions(canvas: HTMLCanvasElement): void {
    const getLocalPos = (e: PointerEvent): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      return {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      };
    };

    const onPointerDown = (e: PointerEvent): void => {
      if (this.completed || !this.engine) {
        return;
      }
      const pos = getLocalPos(e);
      this.isPointerDown = true;
      this.pointerPos = pos;
      this.pointerStart = pos;
      canvas.setPointerCapture?.(e.pointerId);

      // Check if user tapped a rigid body covering that point first
      const bodies = this.items.map((it) => it.body);
      const hitBodies = Matter.Query.point(bodies, pos);

      if (hitBodies.length > 0) {
        this.draggedBody = hitBodies[hitBodies.length - 1] ?? null;
        return;
      }

      // If no tile covers the emergency breaker and breaker is ready, trigger transition!
      if (this.breakerReady && this.isInsideBreaker(pos.x, pos.y)) {
        this.triggerHandoffToAct3();
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!this.isPointerDown || this.completed) {
        return;
      }
      const pos = getLocalPos(e);
      this.pointerPos = pos;

      // When dragging background without gyro, tilt gravity dynamically
      if (!this.draggedBody && !this.deps.sensors.gyroActive) {
        const dx = (pos.x - this.pointerStart.x) / (this.cssWidth * 0.42);
        const dy = (pos.y - this.pointerStart.y) / (this.cssHeight * 0.42);
        const gx = Math.max(-1.1, Math.min(1.1, dx));
        const gy = Math.max(-0.8, Math.min(1.3, 0.85 + dy));
        this.syntheticGravity = { gx, gy };
        const syntheticTiltDeg = Math.round(Math.abs(Math.atan2(gx, Math.max(0.2, gy)) * (180 / Math.PI)));
        this.deps.telemetry.recordTiltDeg(syntheticTiltDeg);
      }
    };

    const onPointerUp = (e: PointerEvent): void => {
      if (this.isPointerDown && !this.draggedBody && this.breakerReady) {
        const pos = getLocalPos(e);
        const bodies = this.items.map((it) => it.body);
        if (Matter.Query.point(bodies, pos).length === 0 && this.isInsideBreaker(pos.x, pos.y)) {
          this.triggerHandoffToAct3();
        }
      }
      this.isPointerDown = false;
      this.draggedBody = null;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    this.cleanupFns.push(() => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
    });

    const onResize = (): void => {
      if (!this.containerEl || !this.canvas || this.completed) {
        return;
      }
      const r = this.containerEl.getBoundingClientRect();
      const nw = Math.max(320, Math.round(r.width));
      const nh = Math.max(480, Math.round(r.height));
      if (nw !== this.cssWidth || nh !== this.cssHeight) {
        this.cssWidth = nw;
        this.cssHeight = nh;
        this.ctx = configureCanvas2D(this.canvas, nw, nh).ctx;
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    this.cleanupFns.push(() => window.removeEventListener('resize', onResize));
  }

  private isInsideBreaker(x: number, y: number): boolean {
    const b = this.breakerRect;
    return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
  }

  private drawEmergencyBreaker(ctx: CanvasRenderingContext2D): void {
    const b = this.breakerRect;
    const pulse = 0.65 + 0.35 * Math.sin(this.elapsedS * 5.2);

    ctx.save();
    // Hazard striped border frame
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(b.x - 6, b.y - 6, b.width + 12, b.height + 12);
    ctx.strokeStyle = this.breakerReady
      ? `rgba(250, 204, 21, ${0.55 + 0.4 * pulse})`
      : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(b.x - 6, b.y - 6, b.width + 12, b.height + 12);

    ctx.fillStyle = this.breakerReady ? '#991B1B' : '#334155';
    ctx.fillRect(b.x, b.y, b.width, b.height);

    ctx.fillStyle = '#FEF08A';
    ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚡ WYŁĄCZNIK AWARYJNY UI', b.x + b.width / 2, b.y + 24);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('[ PRZEŁĄCZ TERMINAL ]', b.x + b.width / 2, b.y + 48);

    const countdown = Math.max(0, Math.ceil(ACT2_AUTO_ADVANCE_SECONDS - this.elapsedS));
    ctx.fillStyle = 'rgba(254, 226, 226, 0.82)';
    ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Auto-przełączenie za ${countdown} s`, b.x + b.width / 2, b.y + 70);
    ctx.restore();
  }

  private drawRigidUiBody(ctx: CanvasRenderingContext2D, item: RigidUiItem): void {
    const { body, spec } = item;
    const w = spec.rect.width;
    const h = spec.rect.height;
    const halfW = w / 2;
    const halfH = h / 2;

    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    if (spec.kind === 'tile' && spec.imageKey) {
      const img = this.deps.assets.tryGetImage(spec.imageKey);
      ctx.fillStyle = spec.bgColor;
      ctx.fillRect(-halfW, -halfH, w, h);
      if (img) {
        ctx.drawImage(img, -halfW, -halfH, w, h);
      }
      // Caption strip
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(-halfW, halfH - 16, w, 16);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.label, 0, halfH - 8, w - 6);

      ctx.strokeStyle = spec.selected ? '#2563EB' : '#CBD5E1';
      ctx.lineWidth = spec.selected ? 3 : 1.5;
      ctx.strokeRect(-halfW, -halfH, w, h);
    } else {
      ctx.fillStyle = spec.bgColor;
      ctx.fillRect(-halfW, -halfH, w, h);
      ctx.strokeStyle = spec.borderColor;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-halfW, -halfH, w, h);

      ctx.fillStyle = spec.textColor;
      ctx.font =
        spec.kind === 'button'
          ? '700 12px ui-monospace, SFMono-Regular, Menlo, monospace'
          : '700 11.5px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.label, 0, 0, w - 16);
    }

    ctx.restore();
  }

  private triggerHandoffToAct3(): void {
    if (this.completed) {
      return;
    }
    this.completed = true;
    this.deps.audio.stopModemTiltLoop();
    // Render one clean final frame onto act2Canvas before freezing and passing to Act 3
    this.render();
    this.deps.audio.playSfx('switch-unlock', { volume: 0.8 });
    this.deps.haptics.pulse(22);

    const frozenCanvas = this.canvas ?? undefined;
    if (frozenCanvas) {
      this.handedOffCanvas = true;
    }
    this.deps.onComplete({ act2Canvas: frozenCanvas });
  }

  private buildFallbackSnapshots(): PhysicsDomSnapshotItem[] {
    const items: PhysicsDomSnapshotItem[] = [];
    const padX = 20;
    const usableW = Math.min(350, this.cssWidth - padX * 2);
    const startX = Math.round((this.cssWidth - usableW) / 2);

    items.push({
      id: 'gov-header',
      kind: 'header',
      label: 'TEST KALIBRACJI SPOKOJU • ETAP 2/2',
      rect: { x: startX, y: 16, width: usableW, height: 40 },
      bgColor: '#0F1D36',
      textColor: '#FFFFFF',
      borderColor: '#213A66',
    });

    items.push({
      id: 'captcha-banner',
      kind: 'card',
      label: 'Wskaż źródło wewnętrznego spokoju',
      rect: { x: startX, y: 68, width: usableW, height: 54 },
      bgColor: '#1D4ED8',
      textColor: '#FFFFFF',
      borderColor: '#1E40AF',
    });

    const gap = 6;
    const tileSize = Math.floor((usableW - gap * 2) / 3);
    const gridTop = 136;

    CAPTCHA_TILES.forEach((tile, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      items.push({
        id: `tile-${idx + 1}`,
        kind: 'tile',
        label: tile.shortCaption,
        rect: {
          x: startX + col * (tileSize + gap),
          y: gridTop + row * (tileSize + gap),
          width: tileSize,
          height: tileSize,
        },
        imageKey: tile.imageKey,
        selected: idx % 4 === 0,
        bgColor: '#E2E8F0',
        textColor: '#FFFFFF',
        borderColor: '#CBD5E1',
      });
    });

    items.push({
      id: 'verify-btn',
      kind: 'button',
      label: '[ ZWERYFIKUJ ]',
      rect: {
        x: startX + usableW - 144,
        y: gridTop + 3 * (tileSize + gap) + 14,
        width: 144,
        height: 44,
      },
      bgColor: '#1D4ED8',
      textColor: '#FFFFFF',
      borderColor: '#1E3A8A',
    });

    return items;
  }
}
