// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Act1ConsentCaptcha } from '../src/acts/Act1ConsentCaptcha';
import { AssetManager } from '../src/core/AssetManager';
import { AudioEngine } from '../src/core/AudioEngine';
import { HapticManager } from '../src/core/HapticManager';
import { TelemetryStore } from '../src/core/TelemetryStore';
import type { ActTransitionPayload } from '../src/core/types';

describe('Act 1 DOM Consent & 3x3 Grid Telemetry + Physics Handoff', () => {
  it('tracks runaway [NIE] attempts within arena bounds, transitions to 3x3 grid, and emits 12 DOM physics snapshots', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const telemetry = new TelemetryStore();
    const onComplete = vi.fn<(payload: ActTransitionPayload) => void>();

    const act1 = new Act1ConsentCaptcha({
      assets: new AssetManager(),
      audio: new AudioEngine(),
      haptics: new HapticManager(),
      telemetry,
      onComplete,
    });

    act1.mount(container);

    const clauseText = container.querySelector('.act1-clause-box')?.textContent ?? '';
    expect(clauseText).toContain('poczytalności');
    expect(clauseText).toContain('ASAP!');
    expect(clauseText).not.toContain('pogody ducha');
    expect(clauseText).not.toContain('NA WCZORAJ');

    const noBtn = container.querySelector<HTMLButtonElement>('#btn-consent-no');
    const yesBtn = container.querySelector<HTMLButtonElement>('#btn-consent-yes');
    expect(noBtn).not.toBeNull();
    expect(yesBtn).not.toBeNull();

    // Attempt to click [NIE] 3 times
    noBtn!.click();
    window.dispatchEvent(new Event('tick'));
    expect(telemetry.getSnapshot().noClickAttempts).toBe(1);
    expect(noBtn!.classList.contains('is-runaway')).toBe(true);

    // Accept consent -> transitions to 3x3 grid
    yesBtn!.click();

    const tiles = container.querySelectorAll<HTMLButtonElement>('.captcha-tile');
    expect(tiles.length).toBe(9);

    // Select tile #2 ('call_15_min') first, then tile #1 ('pusty_ekspres')
    tiles[1]!.click();
    tiles[0]!.click();

    const verifyBtn = container.querySelector<HTMLButtonElement>('#btn-captcha-verify');
    expect(verifyBtn).not.toBeNull();
    verifyBtn!.click();

    const snap = telemetry.getSnapshot();
    expect(snap.captchaClicks).toBe(2);
    expect(snap.captchaFirstTile).toBe('call_15_min');

    expect(onComplete).toHaveBeenCalledTimes(1);
    const payload = onComplete.mock.calls[0]![0];
    // 1 top header + 1 prompt banner + 9 tiles + 1 verify button = 12 rigid bodies for Act 2
    expect(payload.domSnapshots).toHaveLength(12);

    act1.unmount();
    container.remove();
  });
});
