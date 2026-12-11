---
trigger: model_decision
description: "Stosuj podczas implementacji lub przeglądu Aktu 3, sceny Three.js, przejścia CanvasTexture 2D→3D, kamery handoff oraz shadera CRT i animacji wyłączania."
---

# Pipeline Three.js r187 i CRT (Akt 3)

1. **Pixel-Perfect Handoff 2D → 3D**:
   - Płaszczyzna ekranu CRT ma w przestrzeni świata wysokość `H = 2.0` i szerokość `W = 2.0 * (viewportWidth / viewportHeight)` na `z = 0`.
   - Dla `PerspectiveCamera(45, aspect, 0.1, 100)` startowa pozycja kamery to dokładnie:
     `zStart = H / (2 * Math.tan(THREE.MathUtils.degToRad(45) / 2))` (~`2.414214`).
   - W tej pozycji wszystkie cztery narożniki płaszczyzny rzutują się dokładnie na NDC `(±1, ±1)`, co eliminuje jakikolwiek przeskok wizualny przy podmianie Canvas 2D na WebGL.
2. **Zgodność kolorów CanvasTexture**:
   - Ustaw `renderer.outputColorSpace = THREE.SRGBColorSpace`.
   - Na `CanvasTexture` ustaw: `tex.colorSpace = THREE.SRGBColorSpace`, `tex.minFilter = THREE.LinearFilter`, `tex.magFilter = THREE.LinearFilter`, `tex.generateMipmaps = false`.
   - Na materiale ekranu (lub shaderze CRT przed włączeniem efektów) ustaw `toneMapped: false` i `uCrtMix = 0.0` w klatce 0, płynnie rampując efekty CRT dopiero podczas odjazdu kamery.
3. **Shader CRT (jeden przebieg, WebGL 2 / GLSL)**:
   - Zaimplementuj: krzywiznę beczkową (barrel distortion), scanlines z fazą liczoną per-wiersz, maskę fosforową RGB (aperture grille), subtelną aberrację chromatyczną, winietę i delikatny szum/migotanie.
   - Zaimplementuj uniform `uShutdown` (`0.0 → 1.0`): faza `0.0–0.6` ściska oś Y do jasnej poziomej linii ze wzrostem luminancji, faza `0.6–0.9` zwęża oś X do świecącego punktu w centrum, faza `0.9–1.0` wygasza punkt do czerni.
4. **Tekstury PBR obudowy CRT i naklejki**:
   - Użyj tekstur `1024x1024` px (lub KTX2 przez jedną współdzieloną instancję `KTX2Loader` z wywołaniem `detectSupport(renderer)`).
   - Unikaj `FloatType` render targetów i wieloprzebiegowego HDR (niestabilne na mobilnych GPU iOS); wyłącz lub ogranicz antialias, jeśli FPS spada poniżej 50.
5. **Czyszczenie zasobów**:
   - W `unmount()` przejdź całe drzewo `scene.traverse(...)`, wywołaj `dispose()` na każdej geometrii, materiale i wszystkich mapach tekstur, wywołaj `canvasTexture.dispose()`, `renderer.dispose()`, usuń `renderer.domElement` i zweryfikuj w logach dev, że `renderer.info.memory.textures === 0`.
