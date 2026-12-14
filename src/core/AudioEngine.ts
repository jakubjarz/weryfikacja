interface AudioSessionLike {
  type: string;
}

interface NavigatorWithAudioSession extends Navigator {
  readonly audioSession?: AudioSessionLike;
}

interface WindowWithWebkitAudio extends Window {
  readonly webkitAudioContext?: typeof AudioContext;
}

export interface EqualPowerGains {
  highGain: number;
  lowGain: number;
}

/**
 * Equal-power cosine/sine crossfade for normalized budget b in [0, 1].
 * Guarantees highGain^2 + lowGain^2 === 1 across the entire range.
 */
export function computeEqualPowerGains(budgetNormalized: number): EqualPowerGains {
  const b = Math.max(0, Math.min(1, budgetNormalized));
  const angle = (1 - b) * (Math.PI / 2);
  return {
    highGain: Math.cos(angle),
    lowGain: Math.sin(angle),
  };
}

/**
 * Below 40% budget, linearly ramps LFO tape-warble detune amplitude up to 45 cents at 0%.
 */
export function computeTapeDetuneCents(budgetPct: number): number {
  const clamped = Math.max(0, Math.min(100, budgetPct));
  if (clamped >= 40) {
    return 0;
  }
  return ((40 - clamped) / 40) * 45;
}

/**
 * Maps sideways device tilt |gx| (0 = upright, ~1 = horizontal 90-deg sideways)
 * to 90s dial-up modem gain (0 when upright within ~3.5-deg deadzone, louder as tilted further sideways).
 */
export function computeModemTiltGain(lateralGx: number): number {
  const absGx = Math.min(1, Math.abs(lateralGx));
  const deadzone = 0.06;
  if (absGx <= deadzone) {
    return 0;
  }
  const normalized = Math.min(1, (absGx - deadzone) / 0.78);
  return Number((normalized * 0.88).toFixed(4));
}

interface DualArcadeLoopRig {
  highSource: AudioBufferSourceNode;
  lowSource: AudioBufferSourceNode;
  highGain: GainNode;
  lowGain: GainNode;
  masterLoopGain: GainNode;
  lfoOsc: OscillatorNode;
  lfoDepth: GainNode;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private readonly decodedBuffers = new Map<string, AudioBuffer>();
  private decodingPromise: Promise<void> | null = null;

  private singleLoopSource: AudioBufferSourceNode | null = null;
  private singleLoopGain: GainNode | null = null;
  private modemSource: AudioBufferSourceNode | null = null;
  private modemGain: GainNode | null = null;
  private dualRig: DualArcadeLoopRig | null = null;
  private resumeListenerAttached = false;

  public get state(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  /**
   * Must be invoked synchronously inside a trusted user gesture (touchend / click).
   * Sets navigator.audioSession.type = 'playback' BEFORE instantiating AudioContext
   * so iOS Safari bypasses the physical Ring/Silent mute switch.
   */
  public unlockFromUserGesture(): void {
    if (typeof window === 'undefined') {
      return;
    }

    const nav = window.navigator as NavigatorWithAudioSession;
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Ignore read-only implementations on non-WebKit browsers
      }
    }

    if (!this.ctx) {
      const AudioCtx = window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.22;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.88;
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.ctx.addEventListener('statechange', () => {
        if (!this.ctx) {
          return;
        }
        const currentState = this.ctx.state as string;
        if (currentState === 'interrupted' || currentState === 'suspended') {
          this.attachRecoveryGesture();
        }
      });
    }

    if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {
        this.attachRecoveryGesture();
      });
    }

    // Play a 1-frame silent buffer synchronously to fully prime WebKit audio output
    try {
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Safe no-op if context is still transitioning
    }
  }

  public async decodeAllRawBuffers(rawMap: ReadonlyMap<string, ArrayBuffer>): Promise<void> {
    if (!this.ctx) {
      this.unlockFromUserGesture();
    }
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    if (this.decodingPromise) {
      return this.decodingPromise;
    }

    this.decodingPromise = (async () => {
      const tasks: Promise<void>[] = [];
      for (const [key, rawBuf] of rawMap.entries()) {
        if (this.decodedBuffers.has(key)) {
          continue;
        }
        tasks.push(
          (async () => {
            // Slice buffer so raw ArrayBuffer remains intact if ever re-decoded
            const cloned = rawBuf.slice(0);
            const audioBuf = await ctx.decodeAudioData(cloned);
            this.decodedBuffers.set(key, audioBuf);
          })(),
        );
      }
      await Promise.all(tasks);
    })();

    return this.decodingPromise;
  }

  public playSfx(
    key: string,
    options?: { volume?: number; playbackRate?: number },
  ): void {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => undefined);
    }
    const buf = this.decodedBuffers.get(key);
    if (!buf) {
      return;
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buf;
    source.playbackRate.value = options?.playbackRate ?? 1.0;

    const gain = this.ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1.5, options?.volume ?? 0.75));

    source.connect(gain);
    gain.connect(this.masterGain);
    source.start(0);
  }

  public startSingleLoop(key: string, volume = 0.45): void {
    this.stopSingleLoop();
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const buf = this.decodedBuffers.get(key);
    if (!buf) {
      return;
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = buf.duration;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(volume, this.ctx.currentTime + 0.25);

    source.connect(gain);
    gain.connect(this.masterGain);
    source.start(0);

    this.singleLoopSource = source;
    this.singleLoopGain = gain;
  }

  public stopSingleLoop(): void {
    if (this.singleLoopSource) {
      try {
        this.singleLoopSource.stop();
        this.singleLoopSource.disconnect();
      } catch {
        // Ignore already stopped source
      }
      this.singleLoopSource = null;
    }
    if (this.singleLoopGain) {
      this.singleLoopGain.disconnect();
      this.singleLoopGain = null;
    }
  }

  public startModemTiltLoop(): void {
    this.stopModemTiltLoop();
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const buf = this.decodedBuffers.get('modem-90s-loop');
    if (!buf) {
      return;
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = buf.duration;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    source.connect(gain);
    gain.connect(this.masterGain);
    source.start(0);

    this.modemSource = source;
    this.modemGain = gain;
  }

  public updateModemTilt(lateralGx: number): void {
    if (!this.ctx || !this.modemGain || !this.modemSource) {
      return;
    }
    const targetGain = computeModemTiltGain(lateralGx);
    const now = this.ctx.currentTime;
    this.modemGain.gain.setTargetAtTime(targetGain, now, 0.035);
    const rate = 0.96 + (targetGain / 0.88) * 0.14;
    this.modemSource.playbackRate.setTargetAtTime(rate, now, 0.05);
  }

  public stopModemTiltLoop(): void {
    if (this.modemSource) {
      try {
        this.modemSource.stop();
        this.modemSource.disconnect();
      } catch {
        // Ignore already stopped source
      }
      this.modemSource = null;
    }
    if (this.modemGain) {
      this.modemGain.disconnect();
      this.modemGain = null;
    }
  }

  public startArcadeDualLoop(initialBudgetPct = 100): void {
    this.stopArcadeDualLoop();
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const highBuf = this.decodedBuffers.get('arcade-high-budget');
    const lowBuf = this.decodedBuffers.get('arcade-low-budget');
    if (!highBuf || !lowBuf) {
      return;
    }

    // Exact shared loop boundary prevents any phase drift across repeats
    const sharedLoopEnd = Math.min(highBuf.duration, lowBuf.duration);
    const startAt = this.ctx.currentTime + 0.02;

    const highSource = this.ctx.createBufferSource();
    highSource.buffer = highBuf;
    highSource.loop = true;
    highSource.loopStart = 0;
    highSource.loopEnd = sharedLoopEnd;

    const lowSource = this.ctx.createBufferSource();
    lowSource.buffer = lowBuf;
    lowSource.loop = true;
    lowSource.loopStart = 0;
    lowSource.loopEnd = sharedLoopEnd;

    const { highGain: hg, lowGain: lg } = computeEqualPowerGains(initialBudgetPct / 100);
    const highGain = this.ctx.createGain();
    highGain.gain.value = hg;

    const lowGain = this.ctx.createGain();
    lowGain.gain.value = lg;

    const masterLoopGain = this.ctx.createGain();
    masterLoopGain.gain.value = 0.68;

    const lfoOsc = this.ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = 2.6;

    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = computeTapeDetuneCents(initialBudgetPct);

    lfoOsc.connect(lfoDepth);
    lfoDepth.connect(highSource.detune);
    lfoDepth.connect(lowSource.detune);

    highSource.connect(highGain);
    lowSource.connect(lowGain);
    highGain.connect(masterLoopGain);
    lowGain.connect(masterLoopGain);
    masterLoopGain.connect(this.masterGain);

    lfoOsc.start(startAt);
    highSource.start(startAt);
    lowSource.start(startAt);

    this.dualRig = {
      highSource,
      lowSource,
      highGain,
      lowGain,
      masterLoopGain,
      lfoOsc,
      lfoDepth,
    };
  }

  public updateArcadeBudget(budgetPct: number): void {
    if (!this.ctx || !this.dualRig) {
      return;
    }
    const now = this.ctx.currentTime;
    const { highGain, lowGain } = computeEqualPowerGains(budgetPct / 100);
    const detuneCents = computeTapeDetuneCents(budgetPct);

    this.dualRig.highGain.gain.setTargetAtTime(highGain, now, 0.025);
    this.dualRig.lowGain.gain.setTargetAtTime(lowGain, now, 0.025);
    this.dualRig.lfoDepth.gain.setTargetAtTime(detuneCents, now, 0.035);
  }

  public stopArcadeDualLoop(): void {
    if (!this.dualRig) {
      return;
    }
    const rig = this.dualRig;
    this.dualRig = null;
    try {
      rig.highSource.stop();
      rig.lowSource.stop();
      rig.lfoOsc.stop();
    } catch {
      // Safe no-op
    }
    rig.highSource.disconnect();
    rig.lowSource.disconnect();
    rig.lfoOsc.disconnect();
    rig.lfoDepth.disconnect();
    rig.highGain.disconnect();
    rig.lowGain.disconnect();
    rig.masterLoopGain.disconnect();
  }

  private attachRecoveryGesture(): void {
    if (this.resumeListenerAttached || typeof document === 'undefined') {
      return;
    }
    this.resumeListenerAttached = true;
    const recover = (): void => {
      if (this.ctx && this.ctx.state !== 'running') {
        void this.ctx.resume().finally(() => {
          this.resumeListenerAttached = false;
        });
      } else {
        this.resumeListenerAttached = false;
      }
      document.removeEventListener('touchend', recover);
      document.removeEventListener('click', recover);
    };
    document.addEventListener('touchend', recover, { once: true });
    document.addEventListener('click', recover, { once: true });
  }
}
