---
trigger: glob
globs: "**/*.ts, **/*.css, **/*.glsl"
description: "Rygorystyczne reguły zgodności z iOS Safari (pamięć Canvas/WebGL, viewport, żyroskop, audio, haptyka i eksport PNG)."
---

# Strażniki iOS Safari (2026)

1. **Pamięć Canvas i WebGL**:
   - Nie przekraczaj `16_777_216` pikseli na pojedynczym elemencie `<canvas>`.
   - Nie zmieniaj rozmiaru aktywnej kanwy WebGL w pętli animacji ani bez debounce (~150 ms) — resize on-screen WebGL canvas wycieka pamięć na iOS Safari.
   - Obsłuż zdarzenia `webglcontextlost` (`e.preventDefault()`) oraz `webglcontextrestored`.
2. **Blokada gestów systemowych**:
   - W CSS ustaw `html { overscroll-behavior-y: none; overflow: hidden; height: 100%; }` i `touch-action: none` na elementach sceny i kanwach.
   - Zaimplementuj strażnik blokujący double-tap zoom (`touchend` delta < 300 ms) bez blokowania normalnego klikania przycisków UI.
   - Nie opieraj pozycji fizycznych brył o `getBoundingClientRect()` na elementach `position: fixed` podczas scrollowania; cały kontener sceny musi być nieprzewijalnym kontenerem `100dvh`.
3. **Żyroskop (Akt 2)**:
   - Używaj wyłącznie projekcji wolnej od gimbal locka z kątów W3C `beta` i `gamma`:
     `gx = Math.sin(gammaRad) * Math.cos(betaRad)`
     `gy = Math.sin(betaRad)`
   - Nigdy nie mapuj surowego `event.gamma / 90` na oś X (powoduje skoki o 180 stopni przy telefonie trzymanym pionowo).
   - Zawsze zapewnij płynny fallback dotykowy/myszowy dla desktopu i odrzuconych uprawnień.
4. **Fizyka Matter.js (Akt 2)**:
   - Uruchamiaj `Matter.Engine.update(engine, FIXED_DT)` ze stałym krokiem `1000 / 60` ms, akumulatorem czasu, limitem `maxDelta = 50` ms (ochrona po powrocie karty z tła) i limitem maks. 3 kroków fizyki na klatkę.
5. **Haptyka (iOS 26.5+)**:
   - Android: `navigator.vibrate(...)` z bezpiecznym sprawdzeniem dostępności.
   - iOS: programowe klikanie ukrytego `<input type="checkbox" switch>` nie działa na iOS 26.5+. Dla kluczowych przycisków UI użyj opcjonalnie nakładki `<label>` powiązanej z ukrytym `input[switch]` przechwytującej fizyczny tap użytkownika; dla kolizji fizycznych i suwaków zapewnij krótkie mikro-kliknięcia Web Audio.
