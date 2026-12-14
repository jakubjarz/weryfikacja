export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanPath}`;
}

export interface ImageAssetEntry {
  key: string;
  path: string;
  label: string;
}

export interface AudioAssetEntry {
  key: string;
  path: string;
  label: string;
}

export const RUNTIME_IMAGE_MANIFEST: readonly ImageAssetEntry[] = [
  { key: 'agency-seal', path: 'assets/images/agency-seal.png', label: 'Pieczęć urzędowa' },
  { key: 'captcha-01', path: 'assets/images/captcha-01.webp', label: 'Wzorzec weryfikacji #01' },
  { key: 'captcha-02', path: 'assets/images/captcha-02.webp', label: 'Wzorzec weryfikacji #02' },
  { key: 'captcha-03', path: 'assets/images/captcha-03.webp', label: 'Wzorzec weryfikacji #03' },
  { key: 'captcha-04', path: 'assets/images/captcha-04.webp', label: 'Wzorzec weryfikacji #04' },
  { key: 'captcha-05', path: 'assets/images/captcha-05.webp', label: 'Wzorzec weryfikacji #05' },
  { key: 'captcha-06', path: 'assets/images/captcha-06.webp', label: 'Wzorzec weryfikacji #06' },
  { key: 'captcha-07', path: 'assets/images/captcha-07.webp', label: 'Wzorzec weryfikacji #07' },
  { key: 'captcha-08', path: 'assets/images/captcha-08.webp', label: 'Wzorzec weryfikacji #08' },
  { key: 'captcha-09', path: 'assets/images/captcha-09.webp', label: 'Wzorzec weryfikacji #09' },
  { key: 'crt-albedo', path: 'assets/textures/crt-albedo.webp', label: 'Tekstura terminala CRT (Albedo)' },
  { key: 'crt-rough-ao', path: 'assets/textures/crt-rough-ao.webp', label: 'Tekstura terminala CRT (PBR)' },
  { key: 'crt-normal', path: 'assets/textures/crt-normal.webp', label: 'Tekstura terminala CRT (Normal)' },
  { key: 'crt-stickers', path: 'assets/textures/crt-stickers.png', label: 'Oznaczenia BHP terminala' },
  { key: 'boss-aaa', path: 'assets/images/boss-aaa.png', label: 'Moduł zarządczy v4' },
  { key: 'boss-potato', path: 'assets/images/boss-potato.png', label: 'Moduł zarządczy trybu awaryjnego' },
  { key: 'arcade-bg-neon', path: 'assets/images/arcade-bg-neon.webp', label: 'Siatka symulacyjna KPI' },
  { key: 'audit-paper', path: 'assets/images/audit-paper.webp', label: 'Arkusz protokołu archiwalnego' },
  { key: 'audit-stamp', path: 'assets/images/audit-stamp.png', label: 'Pieczęć komisji audytowej' },
] as const;

export const RUNTIME_AUDIO_MANIFEST: readonly AudioAssetEntry[] = [
  { key: 'ui-click', path: 'assets/audio/sfx-pack/ui-click.m4a', label: 'Sygnał potwierdzenia UI' },
  { key: 'ui-hover-escape', path: 'assets/audio/sfx-pack/ui-hover-escape.m4a', label: 'Sygnał odmowy formularza' },
  { key: 'captcha-toggle', path: 'assets/audio/sfx-pack/captcha-toggle.m4a', label: 'Sygnał wyboru matrycy' },
  { key: 'captcha-submit', path: 'assets/audio/sfx-pack/captcha-submit.m4a', label: 'Sygnał autoryzacji matrycy' },
  { key: 'hit-01', path: 'assets/audio/sfx-pack/hit-01.m4a', label: 'Próbka akustyczna #01' },
  { key: 'hit-02', path: 'assets/audio/sfx-pack/hit-02.m4a', label: 'Próbka akustyczna #02' },
  { key: 'hit-03', path: 'assets/audio/sfx-pack/hit-03.m4a', label: 'Próbka akustyczna #03' },
  { key: 'switch-unlock', path: 'assets/audio/sfx-pack/switch-unlock.m4a', label: 'Sygnał wyłącznika awaryjnego' },
  { key: 'keypad-beep', path: 'assets/audio/sfx-pack/keypad-beep.m4a', label: 'Ton terminala dostępowego' },
  { key: 'slider-tick', path: 'assets/audio/sfx-pack/slider-tick.m4a', label: 'Impuls suwaka parametrów' },
  { key: 'boss-hit', path: 'assets/audio/sfx-pack/boss-hit.m4a', label: 'Sygnał kolizji KPI' },
  { key: 'stamp-thud', path: 'assets/audio/sfx-pack/stamp-thud.m4a', label: 'Stempel zatwierdzający' },
  { key: 'crt-hum-loop', path: 'assets/audio/crt-hum-loop.m4a', label: 'Tło akustyczne transformatora CRT' },
  { key: 'modem-90s-loop', path: 'assets/audio/modem-90s-loop.m4a', label: 'Modem akustyczny V.34 (56k)' },
  { key: 'arcade-high-budget', path: 'assets/audio/arcade-high-budget.m4a', label: 'Ścieżka operacyjna High-Budget' },
  { key: 'arcade-low-budget', path: 'assets/audio/arcade-low-budget.m4a', label: 'Ścieżka operacyjna Low-Budget' },
  { key: 'alarm-collapse', path: 'assets/audio/stingers/alarm-collapse.m4a', label: 'Sygnał przeciążenia układu' },
  { key: 'crt-power-off', path: 'assets/audio/stingers/crt-power-off.m4a', label: 'Impuls wygaszania kineskopu' },
  { key: 'audit-fanfare', path: 'assets/audio/stingers/audit-fanfare.m4a', label: 'Sygnał zakończenia protokołu' },
] as const;

export interface PreloadProgress {
  loaded: number;
  total: number;
  percent: number;
  currentLabel: string;
}

export class AssetManager {
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly rawAudioBuffers = new Map<string, ArrayBuffer>();
  private preloadPromise: Promise<void> | null = null;
  private isLoaded = false;

  public get loaded(): boolean {
    return this.isLoaded;
  }

  public async preloadAll(onProgress?: (progress: PreloadProgress) => void): Promise<void> {
    if (this.isLoaded) {
      onProgress?.({
        loaded: 1,
        total: 1,
        percent: 100,
        currentLabel: 'Wszystkie moduły gotowe',
      });
      return;
    }

    if (this.preloadPromise) {
      return this.preloadPromise;
    }

    const total = RUNTIME_IMAGE_MANIFEST.length + RUNTIME_AUDIO_MANIFEST.length;
    let loaded = 0;

    const report = (label: string): void => {
      loaded += 1;
      const percent = Math.min(100, Math.round((loaded / total) * 100));
      onProgress?.({
        loaded,
        total,
        percent,
        currentLabel: label,
      });
    };

    this.preloadPromise = (async () => {
      const imageTasks = RUNTIME_IMAGE_MANIFEST.map(async (entry) => {
        const img = await this.loadImageElement(assetUrl(entry.path));
        this.images.set(entry.key, img);
        report(entry.label);
      });

      const audioTasks = RUNTIME_AUDIO_MANIFEST.map(async (entry) => {
        const response = await fetch(assetUrl(entry.path));
        if (!response.ok) {
          throw new Error(`Błąd pobierania zasobu audio ${entry.path}: HTTP ${response.status}`);
        }
        const arrayBuf = await response.arrayBuffer();
        this.rawAudioBuffers.set(entry.key, arrayBuf);
        report(entry.label);
      });

      await Promise.all([...imageTasks, ...audioTasks]);
      this.isLoaded = true;
    })();

    return this.preloadPromise;
  }

  public getImage(key: string): HTMLImageElement {
    const img = this.images.get(key);
    if (!img) {
      throw new Error(`Obraz "${key}" nie został załadowany przez AssetManager.`);
    }
    return img;
  }

  public tryGetImage(key: string): HTMLImageElement | undefined {
    return this.images.get(key);
  }

  public getRawAudioEntries(): ReadonlyMap<string, ArrayBuffer> {
    return this.rawAudioBuffers;
  }

  private loadImageElement(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => resolve(img)).catch(() => resolve(img));
        } else {
          resolve(img);
        }
      };
      img.onerror = () => reject(new Error(`Nie udało się załadować obrazu: ${src}`));
      img.src = src;
    });
  }
}
