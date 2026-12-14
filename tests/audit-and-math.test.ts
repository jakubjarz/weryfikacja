import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeScriptedPreloadState, formatCaseNumber } from '../src/acts/Act0Preloader';
import { ACT2_AUTO_ADVANCE_SECONDS } from '../src/acts/Act2PhysicsCollapse';
import {
  CRT_CAMERA_FOV_DEG,
  CRT_WORLD_HEIGHT,
  computeExactHandoffCameraZ,
} from '../src/acts/Act3CrtMonitor';
import {
  BOSS_DEFEAT_HP,
  createScrambledAdminKeys,
  formatWorkdayClock,
  getVisualBudgetTier,
  isNextDayOvertimeScreenActive,
} from '../src/acts/Act4ArcadeBoss';
import { evaluateTelemetryAudit, pluralizePolish } from '../src/audit/AuditEngine';
import { ACT_DOCUMENT_TITLES, parseRequestedActFromSearch } from '../src/core/AppController';
import { assetUrl } from '../src/core/AssetManager';
import {
  computeEqualPowerGains,
  computeModemTiltGain,
  computeTapeDetuneCents,
} from '../src/core/AudioEngine';
import { projectGravityFromW3C, w3cEulerFromPhysicalPose } from '../src/core/SensorManager';
import type { TelemetrySnapshot } from '../src/core/types';

function makeSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    noClickAttempts: 0,
    act1HesitationMs: 2100,
    captchaClicks: 2,
    captchaFirstTile: 'inne',
    gyroUsed: false,
    maxTiltDeg: 14,
    firstSlider: 'budget',
    minBudgetPct: 45,
    arcadeHonestS: 8.5,
    hitsTaken: 2,
    ...overrides,
  };
}

describe('W3C Gimbal-Lock-Free Gyroscope Projection (Act 2)', () => {
  it('returns gx ≈ 0.087 without 180-degree sign flip at pitch = 90.1°, roll = +5°', () => {
    const { beta, gamma } = w3cEulerFromPhysicalPose(90.1, 5.0);
    // Confirm browser gamma jumps near -88.9 deg past vertical (naive gamma/90 would be -0.987!)
    expect(gamma).toBeLessThan(-85);

    const { gx, gy } = projectGravityFromW3C(beta, gamma);
    expect(gx).toBeCloseTo(Math.sin((5 * Math.PI) / 180), 3); // ~ 0.087156
    expect(gx).toBeCloseTo(0.087, 3);
    expect(gy).toBeCloseTo(0.996, 2);
  });

  it('remains continuous across pitch 89.9° -> 90.0° -> 90.1° for ±15° lateral roll', () => {
    const samples = [89.5, 89.9, 90.0, 90.1, 90.5].map((pitch) => {
      const { beta, gamma } = w3cEulerFromPhysicalPose(pitch, -15);
      return projectGravityFromW3C(beta, gamma);
    });
    for (const s of samples) {
      expect(s.gx).toBeCloseTo(-Math.sin((15 * Math.PI) / 180), 3);
    }
  });
});

describe('Pixel-Perfect 2D -> 3D Camera Handoff (Act 3)', () => {
  it('projects all 4 CRT screen corners to exact NDC (±1, ±1) across mobile viewports', () => {
    const zStart = computeExactHandoffCameraZ(CRT_WORLD_HEIGHT, CRT_CAMERA_FOV_DEG);
    expect(zStart).toBeCloseTo(2.41421356, 6);

    const viewports: Array<[number, number]> = [
      [390, 844],
      [430, 932],
      [412, 915],
      [360, 800],
    ];

    for (const [vw, vh] of viewports) {
      const aspect = vw / vh;
      const worldW = CRT_WORLD_HEIGHT * aspect;
      const cam = new THREE.PerspectiveCamera(CRT_CAMERA_FOV_DEG, aspect, 0.1, 100);
      cam.position.set(0, 0, zStart);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();

      const corners = [
        new THREE.Vector3(-worldW / 2, -CRT_WORLD_HEIGHT / 2, 0),
        new THREE.Vector3(worldW / 2, -CRT_WORLD_HEIGHT / 2, 0),
        new THREE.Vector3(-worldW / 2, CRT_WORLD_HEIGHT / 2, 0),
        new THREE.Vector3(worldW / 2, CRT_WORLD_HEIGHT / 2, 0),
      ];

      const expected = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ];

      corners.forEach((c, idx) => {
        const ndc = c.clone().project(cam);
        expect(ndc.x).toBeCloseTo(expected[idx]![0]!, 5);
        expect(ndc.y).toBeCloseTo(expected[idx]![1]!, 5);
      });
    }
  });
});

describe('Equal-Power Audio Crossfade & LFO Tape Detune (Act 4)', () => {
  it('preserves constant acoustic power (g_high^2 + g_low^2 === 1) across 0..100% budget', () => {
    for (let pct = 0; pct <= 100; pct += 5) {
      const { highGain, lowGain } = computeEqualPowerGains(pct / 100);
      expect(highGain * highGain + lowGain * lowGain).toBeCloseTo(1.0, 6);
    }
    const mid = computeEqualPowerGains(0.5);
    expect(mid.highGain).toBeCloseTo(Math.SQRT1_2, 5);
    expect(mid.lowGain).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('ramps LFO detune from 0 cents at >=40% budget up to 45 cents at 0% budget', () => {
    expect(computeTapeDetuneCents(100)).toBe(0);
    expect(computeTapeDetuneCents(40)).toBe(0);
    expect(computeTapeDetuneCents(20)).toBeCloseTo(22.5, 4);
    expect(computeTapeDetuneCents(0)).toBeCloseTo(45, 4);
  });

  it('switches visual budget tiers at 65% and 30% thresholds', () => {
    expect(getVisualBudgetTier(100)).toBe('aaa');
    expect(getVisualBudgetTier(65)).toBe('aaa');
    expect(getVisualBudgetTier(64)).toBe('flat2005');
    expect(getVisualBudgetTier(30)).toBe('flat2005');
    expect(getVisualBudgetTier(29)).toBe('potato');
    expect(getVisualBudgetTier(0)).toBe('potato');
  });
});

describe('AuditEngine: 6 Personas & Polish Numeral Declension (Act 5)', () => {
  it('declines Polish numerals accurately across 0, 1, 2..4, 5..21, 22..24', () => {
    expect(pluralizePolish(0, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelków');
    expect(pluralizePolish(1, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelek');
    expect(pluralizePolish(2, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelki');
    expect(pluralizePolish(4, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelki');
    expect(pluralizePolish(5, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelków');
    expect(pluralizePolish(12, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelków');
    expect(pluralizePolish(14, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelków');
    expect(pluralizePolish(22, 'kafelek', 'kafelki', 'kafelków')).toBe('kafelki');
  });

  it('Persona 1: classifies ruthless budget slasher as DYREKTOR DS. CIĘĆ I OPTYMALIZACJI', () => {
    const rep = evaluateTelemetryAudit(
      makeSnapshot({
        minBudgetPct: 0,
        noClickAttempts: 0,
        act1HesitationMs: 900,
        captchaClicks: 1,
        captchaFirstTile: 'pusty_ekspres',
      }),
    );
    expect(rep.archetypeId).toBe('COST_CUTTER');
    expect(rep.archetypeTitle).toBe('DYREKTOR DS. CIĘĆ I OPTYMALIZACJI');
    expect(rep.corporateGrade).toBe('A+ (Awans poziomy bez podwyżki)');
    expect(rep.points[0]).toContain('0,9 s bez czytania');
    expect(rep.points[1]).toContain('1 kafelek');
    expect(rep.points[3]).toContain('0%');
  });

  it('Persona 2: classifies persistent [NIE] chaser as OPORNIK PROCEDURALNY KLASY II', () => {
    const rep = evaluateTelemetryAudit(
      makeSnapshot({
        noClickAttempts: 5,
        minBudgetPct: 10, // Even if budget was cut later, noClickAttempts >= 3 disqualifies Priority 1 (<=1) and hits Priority 2!
        captchaClicks: 3,
        captchaFirstTile: 'call_15_min',
      }),
    );
    expect(rep.archetypeId).toBe('PROCEDURAL_RESISTOR');
    expect(rep.archetypeTitle).toBe('OPORNIK PROCEDURALNY KLASY II');
    expect(rep.points[0]).toContain('5×');
    expect(rep.points[1]).toContain('3 kafelki');
    expect(rep.points[1]).toContain('syndrom sztokholmski');
  });

  it('Persona 3: classifies Boss Ego slider opener as CHIRURG KORPORACYJNEGO EGO', () => {
    const rep = evaluateTelemetryAudit(
      makeSnapshot({
        noClickAttempts: 1,
        minBudgetPct: 60,
        firstSlider: 'boss_ego',
        maxTiltDeg: 62,
        gyroUsed: true,
      }),
    );
    expect(rep.archetypeId).toBe('EGO_SURGEON');
    expect(rep.archetypeTitle).toBe('CHIRURG KORPORACYJNEGO EGO');
    expect(rep.corporateGrade).toContain('S (');
    expect(rep.points[2]).toContain('62°');
    expect(rep.points[3]).toContain('Ego Bossa');
  });

  it('Persona 4: classifies careful ToS reader as ARCHIWISTA REGULAMINÓW', () => {
    const rep = evaluateTelemetryAudit(
      makeSnapshot({
        noClickAttempts: 0,
        minBudgetPct: 50,
        firstSlider: 'gravity',
        act1HesitationMs: 6800,
        captchaClicks: 5,
        captchaFirstTile: 'blad_404',
      }),
    );
    expect(rep.archetypeId).toBe('CLAUSE_ARCHIVIST');
    expect(rep.archetypeTitle).toBe('ARCHIWISTA REGULAMINÓW');
    expect(rep.points[1]).toContain('5 kafelków');
  });

  it('Persona 5: classifies >22s honest arcade fighter as MĘCZENNIK DEADLINE\'ÓW', () => {
    const rep = evaluateTelemetryAudit(
      makeSnapshot({
        noClickAttempts: 0,
        act1HesitationMs: 2000,
        minBudgetPct: 80,
        firstSlider: 'budget',
        arcadeHonestS: 26.4,
        hitsTaken: 7,
      }),
    );
    expect(rep.archetypeId).toBe('DEADLINE_MARTYR');
    expect(rep.archetypeTitle).toBe("MĘCZENNIK DEADLINE'ÓW");
    expect(rep.points[3]).toContain('26,4 s');
    expect(rep.points[3]).toContain('7 trafień');
  });

  it('Persona 6: classifies balanced player into default CERTYFIKOWANY ANOMALISTA UX', () => {
    const rep = evaluateTelemetryAudit(
      makeSnapshot({
        noClickAttempts: 1,
        act1HesitationMs: 2400,
        minBudgetPct: 50,
        firstSlider: 'gravity',
        arcadeHonestS: 9.0,
      }),
    );
    expect(rep.archetypeId).toBe('UX_ANOMALIST');
    expect(rep.archetypeTitle).toBe('CERTYFIKOWANY ANOMALISTA UX');
  });
});

describe('Cover Identity, Dynamic Titles & Base Path Helpers', () => {
  it('formats dynamic case number as SPRAWA: YYYY/MM/404-B', () => {
    expect(formatCaseNumber(new Date('2026-12-11T10:00:00Z'))).toBe('SPRAWA: 2026/12/404-B');
  });

  it('maps exact document.title strings per Act 0..5', () => {
    expect(ACT_DOCUMENT_TITLES[0]).toBe('Weryfikacja (v2.4)');
    expect(ACT_DOCUMENT_TITLES[1]).toBe('Weryfikacja (v2.4)');
    expect(ACT_DOCUMENT_TITLES[2]).toBe('Błąd grawitacji (500)');
    expect(ACT_DOCUMENT_TITLES[3]).toBe('Brak sygnału — CRT');
    expect(ACT_DOCUMENT_TITLES[4]).toBe('ZAPISZ ZMIANY (PILNE)');
    expect(ACT_DOCUMENT_TITLES[5]).toBe('Audyt zakończony');
  });

  it('parses ?act=0..5 query parameter safely', () => {
    expect(parseRequestedActFromSearch('?act=3')).toBe(3);
    expect(parseRequestedActFromSearch('?act=0')).toBe(0);
    expect(parseRequestedActFromSearch('?act=9')).toBeNull();
    expect(parseRequestedActFromSearch('')).toBeNull();
  });

  it('normalizes relative asset paths without double slashes', () => {
    expect(assetUrl('/assets/images/agency-seal.png')).toBe('/assets/images/agency-seal.png');
    expect(assetUrl('assets/images/agency-seal.png')).toBe('/assets/images/agency-seal.png');
  });
});

describe('Act 0 Scripted 97% Preload & Act 4 Clock/Keypad Mechanics', () => {
  it('follows +7%/2s -> 67% (3s) -> 69% (3s) -> 2% -> smooth 97% (4s) -> permanent 97%', () => {
    expect(computeScriptedPreloadState(0).displayPercent).toBe(0);
    expect(computeScriptedPreloadState(2000).displayPercent).toBe(7);
    expect(computeScriptedPreloadState(4000).displayPercent).toBe(14);
    expect(computeScriptedPreloadState(18_000).displayPercent).toBe(63);

    // 67% hold for 3s (20s..23s)
    expect(computeScriptedPreloadState(20_000).displayPercent).toBe(67);
    expect(computeScriptedPreloadState(22_999).displayPercent).toBe(67);

    // 69% hold for 3s (23s..26s)
    expect(computeScriptedPreloadState(23_000).displayPercent).toBe(69);
    expect(computeScriptedPreloadState(25_999).displayPercent).toBe(69);

    // Reverts to 2%
    expect(computeScriptedPreloadState(26_100).displayPercent).toBe(2);

    // Smoothly advances from 2% to 97% over 4s (midpoint at 28.6s = 49.5%)
    const mid = computeScriptedPreloadState(28_600);
    expect(mid.exactPercent).toBeCloseTo(49.5, 2);
    expect(mid.finished).toBe(false);

    // Permanently locks at 97%
    const end = computeScriptedPreloadState(30_600);
    expect(end.displayPercent).toBe(97);
    expect(end.finished).toBe(true);
    expect(computeScriptedPreloadState(120_000).displayPercent).toBe(97);
  });

  it('formats Act 4 digital overtime clock starting at 17:00 (+15 min per boss hit)', () => {
    expect(formatWorkdayClock(0)).toBe('17:00');
    expect(formatWorkdayClock(1)).toBe('17:15');
    expect(formatWorkdayClock(2)).toBe('17:30');
    expect(formatWorkdayClock(4)).toBe('18:00');
    expect(formatWorkdayClock(28)).toBe('00:00');
  });

  it('scrambles Act 4 keypad letters and digits while preserving all admin123 keys', () => {
    const keys = createScrambledAdminKeys(() => 0.37);
    expect(keys).toHaveLength(16);
    expect(keys.slice(-2)).toEqual(['⌫', 'OK']);
    for (const ch of ['a', 'd', 'm', 'i', 'n', '1', '2', '3']) {
      expect(keys).toContain(ch);
    }
    const joined = keys.slice(0, 14).join('');
    expect(joined.includes('admin123')).toBe(false);
  });

  it('sets Act 2 auto-advance to 30s and increases 90s modem volume with sideways tilt', () => {
    expect(ACT2_AUTO_ADVANCE_SECONDS).toBe(30);
    expect(computeModemTiltGain(0)).toBe(0);
    expect(computeModemTiltGain(0.05)).toBe(0);
    expect(computeModemTiltGain(-0.05)).toBe(0);

    const lightTilt = computeModemTiltGain(0.25);
    const mediumTilt = computeModemTiltGain(-0.55);
    const fullTilt = computeModemTiltGain(0.92);
    expect(lightTilt).toBeGreaterThan(0);
    expect(mediumTilt).toBeGreaterThan(lightTilt);
    expect(fullTilt).toBeGreaterThan(mediumTilt);
    expect(fullTilt).toBeCloseTo(0.88, 2);
  });

  it('enforces Boss defeat at -1000% and displays next-day stay screen strictly past 09:00 until 12:00', () => {
    expect(BOSS_DEFEAT_HP).toBe(-1000);

    // 17:00 (0 hits), 00:00 (28 hits), 09:00 (64 hits) -> hidden
    expect(formatWorkdayClock(64)).toBe('09:00');
    expect(isNextDayOvertimeScreenActive(0)).toBe(false);
    expect(isNextDayOvertimeScreenActive(28)).toBe(false);
    expect(isNextDayOvertimeScreenActive(64)).toBe(false);

    // 09:15 (65 hits) through 11:45 (75 hits) -> visible ("ponad 9:00")
    expect(formatWorkdayClock(65)).toBe('09:15');
    expect(isNextDayOvertimeScreenActive(65)).toBe(true);
    expect(formatWorkdayClock(75)).toBe('11:45');
    expect(isNextDayOvertimeScreenActive(75)).toBe(true);

    // 12:00 (76 hits) -> disappears ("Ekran ten znika o 12:00")
    expect(formatWorkdayClock(76)).toBe('12:00');
    expect(isNextDayOvertimeScreenActive(76)).toBe(false);
  });
});


