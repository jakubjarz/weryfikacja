export type ActId = 0 | 1 | 2 | 3 | 4 | 5;

export type CaptchaTileId =
  | 'pusty_ekspres'
  | 'call_15_min'
  | 'paragon_warsztat'
  | 'blad_404'
  | 'inne';

export type SliderId = 'none' | 'budget' | 'boss_ego' | 'gravity';

export interface TelemetrySnapshot {
  noClickAttempts: number;     // Akt 1: liczba prób kliknięcia [NIE]
  act1HesitationMs: number;    // Akt 1: czas wahania w ms przed kliknięciem [TAK]
  captchaClicks: number;       // Akt 1: liczba zaznaczonych kafelków CAPTCHA
  captchaFirstTile: CaptchaTileId;
  gyroUsed: boolean;           // Akt 2: czy przyznano i użyto żyroskopu
  maxTiltDeg: number;          // Akt 2: maks. kąt przechyłu urządzenia w stopniach
  firstSlider: SliderId;       // Akt 4: pierwszy dotknięty suwak w panelu admina
  minBudgetPct: number;        // Akt 4: najniższy ustawiony budżet (0..100)
  arcadeHonestS: number;       // Akt 4: czas walki przed użyciem suwaków (s)
  hitsTaken: number;           // Akt 4: liczba trafień pociskami ASAP
}

export interface PhysicsDomSnapshotItem {
  id: string;
  kind: 'header' | 'card' | 'tile' | 'button';
  label: string;
  rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  imageKey?: string;
  selected?: boolean;
  bgColor: string;
  textColor: string;
  borderColor: string;
}

export interface ActTransitionPayload {
  domSnapshots?: PhysicsDomSnapshotItem[];
  act2Canvas?: HTMLCanvasElement;
}

export interface SceneAct {
  readonly id: ActId;
  mount(container: HTMLElement, payload?: ActTransitionPayload): void | Promise<void>;
  update(dtMs: number): void;
  render(): void;
  unmount(): void;
}
