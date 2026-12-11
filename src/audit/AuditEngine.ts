import type { CaptchaTileId, TelemetrySnapshot } from '../core/types';

export type ArchetypeId =
  | 'COST_CUTTER'
  | 'PROCEDURAL_RESISTOR'
  | 'EGO_SURGEON'
  | 'CLAUSE_ARCHIVIST'
  | 'DEADLINE_MARTYR'
  | 'UX_ANOMALIST';

export interface AuditReport {
  archetypeId: ArchetypeId;
  archetypeTitle: string;
  corporateGrade: string;
  points: [string, string, string, string];
}

/**
 * Grammatically exact Polish numeral declension (singular: 1, paucal: 2..4 except 12..14, plural: 0, 5+, 12..14).
 */
export function pluralizePolish(
  count: number,
  singular: string,
  paucal: string,
  plural: string,
): string {
  const n = Math.abs(Math.trunc(count));
  if (n === 1) {
    return singular;
  }
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return paucal;
  }
  return plural;
}

function formatSecondsPl(msOrSeconds: number, isMilliseconds: boolean): string {
  const sec = isMilliseconds ? msOrSeconds / 1000 : msOrSeconds;
  return sec.toFixed(1).replace('.', ',');
}

function buildAct1ConsentFinding(snap: TelemetrySnapshot): string {
  const secStr = formatSecondsPl(snap.act1HesitationMs, true);
  if (snap.noClickAttempts >= 3) {
    return `Próby kliknięcia [NIE]: ${snap.noClickAttempts}× — wysoki współczynnik oporu, zerowa sprawczość proceduralna.`;
  }
  if (snap.act1HesitationMs < 1500 && snap.noClickAttempts === 0) {
    return `Zgoda podpisana w ${secStr} s bez czytania — wzór do naśladowania dla działu prawnego.`;
  }
  if (snap.act1HesitationMs > 4500) {
    return `Analiza regulaminu trwała ${secStr} s — niebezpieczny nawyk czytania dokumentów przed podpisaniem.`;
  }
  if (snap.noClickAttempts > 0) {
    const noun = pluralizePolish(snap.noClickAttempts, 'próbie', 'próbach', 'próbach');
    return `Oświadczenie podpisano w ${secStr} s po ${snap.noClickAttempts} ${noun} ucieczki od odpowiedzialności.`;
  }
  return `Oświadczenie o zgodności zaakceptowane w ${secStr} s — poziom posłuszeństwa w normie kwartalnej.`;
}

function describeFirstCaptchaTile(tile: CaptchaTileId, count: number): string {
  if (count === 0) {
    return 'nie odnaleziono spokoju na żadnym obrazku — diagnoza niepokojąco trzeźwa.';
  }
  switch (tile) {
    case 'call_15_min':
      return 'uznałeś «krótki call 15 min» za wewnętrzny spokój — syndrom sztokholmski w fazie zaawansowanej.';
    case 'pusty_ekspres':
      return 'pierwszy odruch padł na pusty ekspres do kawy — organizm zasilany wyłącznie kofeiną i siłą woli.';
    case 'paragon_warsztat':
      return 'wskazano paragon z warsztatu na 4 890 zł jako źródło ukojenia — pełna znieczulica budżetowa.';
    case 'blad_404':
      return 'utożsamiono wewnętrzny spokój z Błędem 404 — wniosek filozoficznie bezbłędny.';
    case 'inne':
      return 'poszukiwano ukojenia w anomaliach biurowych — klasyczny objaw czwartego kwartału.';
  }
}

function buildCaptchaFinding(snap: TelemetrySnapshot): string {
  const n = snap.captchaClicks;
  const word = pluralizePolish(n, 'kafelek', 'kafelki', 'kafelków');
  const detail = describeFirstCaptchaTile(snap.captchaFirstTile, n);
  return `W teście CAPTCHA zaznaczono ${n} ${word}: ${detail}`;
}

function buildPhysicsFinding(snap: TelemetrySnapshot): string {
  if (snap.maxTiltDeg >= 35) {
    return `Przechylenie urządzenia o ${snap.maxTiltDeg}° — rozwiązałeś kryzys UX siłą fizyczną. Dział BHP notuje incydent.`;
  }
  if (snap.gyroUsed) {
    return `Aktywny żyroskop (maks. przechył ${snap.maxTiltDeg}°) — zachowano równowagę podczas kolapsu grawitacji UI.`;
  }
  return `Awarię grawitacji (Błąd 500) opanowano manualnie bez żyroskopu (odchylenie wektora: ${snap.maxTiltDeg}°).`;
}

function buildAdminBossFinding(snap: TelemetrySnapshot): string {
  const hitsWord = pluralizePolish(snap.hitsTaken, 'trafienie', 'trafienia', 'trafień');
  const honestStr = formatSecondsPl(snap.arcadeHonestS, false);

  if (snap.minBudgetPct === 0) {
    return `Po otrzymaniu uprawnień obciąłeś budżet do 0% — gotowy materiał na członka zarządu.`;
  }
  if (snap.minBudgetPct <= 15) {
    return `Budżet projektu ścięto do ${snap.minBudgetPct}% (poziom MS Paint) po ${honestStr} s walki — bezwzględna optymalizacja kosztów.`;
  }
  if (snap.firstSlider === 'boss_ego') {
    return `W panelu admina uderzono prosto w Ego Bossa (po ${honestStr} s i ${snap.hitsTaken} ${hitsWord === 'trafienie' ? 'trafieniu' : 'trafieniach'} ASAP).`;
  }
  if (snap.firstSlider === 'gravity') {
    return `Odwrócono grawitację pocisków ASAP przeciwko nadawcy (wcześniej przyjęto ${snap.hitsTaken} ${hitsWord}).`;
  }
  return `Uczciwa walka z deadline'ami trwała ${honestStr} s (przyjęto ${snap.hitsTaken} ${hitsWord}, min. budżet: ${snap.minBudgetPct}%).`;
}

export function evaluateTelemetryAudit(snapshot: TelemetrySnapshot): AuditReport {
  let archetypeId: ArchetypeId = 'UX_ANOMALIST';
  let archetypeTitle = 'CERTYFIKOWANY ANOMALISTA UX';
  let corporateGrade = 'A (Zdatny do pracy przed pierwszą kawą)';

  if (snapshot.minBudgetPct <= 15 && snapshot.noClickAttempts <= 1) {
    archetypeId = 'COST_CUTTER';
    archetypeTitle = 'DYREKTOR DS. CIĘĆ I OPTYMALIZACJI';
    corporateGrade = 'A+ (Awans poziomy bez podwyżki)';
  } else if (snapshot.noClickAttempts >= 3) {
    archetypeId = 'PROCEDURAL_RESISTOR';
    archetypeTitle = 'OPORNIK PROCEDURALNY KLASY II';
    corporateGrade = 'B- (Skierowano na szkolenie z entuzjazmu)';
  } else if (snapshot.firstSlider === 'boss_ego') {
    archetypeId = 'EGO_SURGEON';
    archetypeTitle = 'CHIRURG KORPORACYJNEGO EGO';
    corporateGrade = 'S (Zagrożenie dla kadry zarządzającej)';
  } else if (snapshot.act1HesitationMs > 4500) {
    archetypeId = 'CLAUSE_ARCHIVIST';
    archetypeTitle = 'ARCHIWISTA REGULAMINÓW';
    corporateGrade = 'A- (Zbyt uważny na ten dział)';
  } else if (snapshot.arcadeHonestS > 22) {
    archetypeId = 'DEADLINE_MARTYR';
    archetypeTitle = "MĘCZENNIK DEADLINE'ÓW";
    corporateGrade = 'B+ (Nagroda: dodatkowy projekt w piątek o 16:45)';
  }

  return {
    archetypeId,
    archetypeTitle,
    corporateGrade,
    points: [
      buildAct1ConsentFinding(snapshot),
      buildCaptchaFinding(snapshot),
      buildPhysicsFinding(snapshot),
      buildAdminBossFinding(snapshot),
    ],
  };
}
