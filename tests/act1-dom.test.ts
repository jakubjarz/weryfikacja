// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Act1ConsentCaptcha, NEURALESE_CAPTCHA_PROMPT } from '../src/acts/Act1ConsentCaptcha';
import { AssetManager } from '../src/core/AssetManager';
import { AudioEngine } from '../src/core/AudioEngine';
import { HapticManager } from '../src/core/HapticManager';
import { TelemetryStore } from '../src/core/TelemetryStore';
import type { ActTransitionPayload } from '../src/core/types';

describe('Act 1 DOM Consent (§1-§5) & 4-Attempt Neuralese CAPTCHA + Physics Handoff', () => {
  it('verifies §1-§5 clauses, enforces 4 CAPTCHA attempts switching to Neuralese on attempt 3, and emits 12 DOM physics snapshots', () => {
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
    expect(clauseText).toContain('zdalne przejęcie tego telefonu przez Kubę, bez możliwości');
    expect(clauseText).toContain('Arkusz "Choinka.xlsx" można uruchamiać tylko gdy jest skompilowany z plikiem');
    expect(clauseText).toContain('"Fire.csv"');
    expect(clauseText).not.toContain('pogody ducha');
    expect(clauseText).not.toContain('NA WCZORAJ');

    const noBtn = container.querySelector<HTMLButtonElement>('#btn-consent-no');
    const yesBtn = container.querySelector<HTMLButtonElement>('#btn-consent-yes');
    expect(noBtn).not.toBeNull();
    expect(yesBtn).not.toBeNull();

    noBtn!.click();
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

    // Attempt 1 -> "Źle, spróbuj raz jeszcze" + OK
    verifyBtn!.click();
    expect(onComplete).not.toHaveBeenCalled();
    expect(container.querySelector('#act1-captcha-alert-msg')?.textContent).toBe(
      'Źle, spróbuj raz jeszcze',
    );
    container.querySelector<HTMLButtonElement>('#btn-captcha-alert-ok')!.click();

    // Attempt 2 -> "Źle, udowodnij że nie jesteś robotem." + OK
    tiles[2]!.click();
    verifyBtn!.click();
    expect(onComplete).not.toHaveBeenCalled();
    expect(container.querySelector('#act1-captcha-alert-msg')?.textContent).toBe(
      'Źle, udowodnij że nie jesteś robotem.',
    );
    container.querySelector<HTMLButtonElement>('#btn-captcha-alert-ok')!.click();

    // Attempt 3 -> "Źle, zmiana komunikacji na język Neuralese." + prompt changes to Neuralese
    verifyBtn!.click();
    expect(onComplete).not.toHaveBeenCalled();
    expect(container.querySelector('#act1-captcha-alert-msg')?.textContent).toBe(
      'Źle, zmiana komunikacji na język Neuralese.',
    );
    container.querySelector<HTMLButtonElement>('#btn-captcha-alert-ok')!.click();

    const promptText = container.querySelector('#act1-captcha-prompt')?.textContent ?? '';
    expect(promptText).toContain(NEURALESE_CAPTCHA_PROMPT);

    // Attempt 4 -> passes and transitions to Act 2!
    verifyBtn!.click();
    expect(onComplete).toHaveBeenCalledTimes(1);

    const snap = telemetry.getSnapshot();
    expect(snap.captchaClicks).toBe(2);
    expect(snap.captchaFirstTile).toBe('call_15_min');

    const payload = onComplete.mock.calls[0]![0];
    expect(payload.domSnapshots).toHaveLength(12);

    act1.unmount();
    container.remove();
  });
});
