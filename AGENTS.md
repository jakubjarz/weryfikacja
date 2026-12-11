# Projekt: 6-Aktowa Satyryczna Aplikacja Mobilna (PL)

## Stos Technologiczny (nie zmieniać bez zgody)

- Build: Vite 8.x + TypeScript (`strict: true`, zero `any` w kodzie produkcyjnym)
- 3D: Three.js (r187+, import addonów z `three/addons/...`)
- Fizyka 2D: Matter.js (`matter-js` 0.20.x + `@types/matter-js`)
- Audio: Natywne Web Audio API (zero ciężkich bibliotek wrapperowych)
- Deployment: Statyczny GitHub Pages (HTTPS)

## Niezmienniki Architektoniczne

1. **Brak limitu transferu 15 MB, ale twardy reżim RAM iOS Safari**:
   - Preloader (Akt 0) pobiera pełny zestaw grafik i audio przed startem Aktu 1.
   - NIGDY nie ładuj tekstur 4K do WebGL/Canvas na iOS. Maksymalna tekstura PBR to `1024x1024` px (lub KTX2 Basis Universal).
   - Zawsze ograniczaj DPR: `Math.min(2, window.devicePixelRatio || 1)`.
   - Maksymalnie JEDEN `WebGLRenderer` w całej aplikacji; po wyjściu z Aktu 3 wywołaj pełny `dispose()` geometrii, materiałów, tekstur i renderera.
   - Każdą wygaszaną lub tymczasową kanwę 2D zwalniaj funkcją `releaseCanvas(canvas)` (`width = 1; height = 1; clearRect(0, 0, 1, 1)`).
2. **Ścieżki zasobów dla GitHub Pages**:
   - Wszystkie zasoby z `public/` ładuj WYŁĄCZNIE przez helper `assetUrl(relPath)` z `src/core/AssetManager.ts` oparty o `import.meta.env.BASE_URL`. Zakaz sztywnych ścieżek `/assets/...`.
3. **Mobilny UX i brak natywnej klawiatury**:
   - Viewport oparty o `100dvh` i `env(safe-area-inset-*)`; na `html` ustaw `overscroll-behavior-y: none`.
   - Zakaz używania natywnych pól `<input type="text">` / `<textarea>` w trakcie doświadczenia (unikamy błędu przesunięcia `visualViewport.offsetTop` po zamknięciu klawiatury w iOS 26 Safari). Kod `admin123` w Akcie 4 wprowadza się wbudowaną klawiaturą dotykową lub przyciskiem autofill.
4. **Audio i sensory na iOS Safari**:
   - Jeden globalny `AudioContext`. ZAWSZE ustaw `navigator.audioSession.type = 'playback'` (jeśli istnieje) PRZED utworzeniem `AudioContext`.
   - Odblokowanie audio i `DeviceOrientationEvent.requestPermission()` uruchamiaj synchronicznie w obsłudze gestu użytkownika (`touchend`/`click`), nigdy przy starcie strony ani wyłącznie na `pointerdown`.
   - Formaty audio: wyłącznie stereo `.m4a` (AAC), `.mp3` (z `loopStart`/`loopEnd`) lub `.wav`. ZAKAZ 2-kanałowego Opus w kontenerze MP4 (błąd `decodeAudioData` w iOS Safari).
5. **Eksport PNG (Akt 5)**:
   - Zawsze eksportuj `canvas.toBlob(cb, 'image/png')` — nigdy `'image/webp'` (Safari po cichu zwraca PNG).
6. **Język i dyscyplina testów**:
   - Cały interfejs użytkownika i komunikaty audytu są w naturalnym, poprawnym gramatycznie języku polskim (z prawidłową odmianą liczebników).
   - Nigdy nie osłabiaj ani nie usuwaj asercji w testach, aby wymusić zielony wynik.
7. **Przykrywka (Cover Identity) i metadane PWA/OG**:
   - Etykieta ikony w `manifest.webmanifest` (`short_name`) oraz `apple-mobile-web-app-title` to dokładnie `"Weryfikacja"` (11 znaków, limit ≤12). Tytuł właściwy na Certyfikacie PNG w Akcie 5 to `"PROTOKÓŁ WERYFIKACJI"`, a slug repozytorium to `/weryfikacja/`.
   - Tagi `og:title`, `og:description`, `og:image` oraz ikona aplikacji nie mogą zawierać spoilerów Aktów 2–5.
   - `AppController` aktualizuje `document.title` przy każdym przejściu między aktami (Akt 0–1: `Weryfikacja (v2.4)`, Akt 2: `Błąd grawitacji (500)`, Akt 3: `Brak sygnału — CRT`, Akt 4: `ZAPISZ ZMIANY (PILNE)`, Akt 5: `Audyt zakończony`).
