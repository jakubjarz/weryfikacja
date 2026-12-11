---
name: verify-mobile-act
description: >-
  Verifies a completed Act of the mobile web application in a real browser at
  390x844 mobile viewport using the Antigravity browser subagent, checking
  console errors, failed network requests, memory hygiene, and capturing
  screenshots for the Walkthrough artifact. Use after implementing or modifying
  any Act, UI layout, shader, or asset loader. Don't use for pure TypeScript
  unit tests or GitHub Actions YAML edits (run npm test or deploy-gh-pages
  skill instead).
---

# Weryfikacja Mobilna Aktu (/browser)

Wykonaj dokładnie poniższą sekwencję przed oznaczeniem fazy jako ukończonej:

1. **Kompilacja i typy**:
   - Uruchom `npx tsc --noEmit` oraz `npm run build`. Zatrzymaj się i napraw błędy, jeśli którakolwiek komenda nie przejdzie czysto.
2. **Start podglądu produkcyjnego**:
   - Uruchom `npm run preview -- --port 4173 --host 127.0.0.1` w tle.
3. **Inspekcja subagentem /browser**:
   - Otwórz `http://127.0.0.1:4173` (lub z odpowiednim `base`, jeśli skonfigurowano).
   - Przełącz viewport na mobilny **390x844**.
   - Przeklikaj przepływ aż do weryfikowanego Aktu (użyj opcjonalnego trybu `?act=N` dostępnego wyłącznie w trybie dev/test, a następnie zweryfikuj pełne przejście bez parametrów).
   - Zweryfikuj:
     - **Zero** błędów `console.error` i nieobsłużonych wyjątków `pageerror`.
     - **Zero** zapytań sieciowych zakończonych kodem 404 lub 500 (weryfikacja `import.meta.env.BASE_URL`).
     - Brak poziomego paska przewijania (`document.documentElement.scrollWidth <= 390`).
     - Dla Aktu 3: potwierdź poprawne renderowanie CRT i zerową liczbę tekstur w `renderer.info.memory` po przejściu do Aktu 4.
     - Dla Aktu 5: kliknij przycisk eksportu i zweryfikuj, że wygenerowany Blob ma nagłówek binarny i typ `image/png`.
4. **Dowody wizualne**:
   - Zrób minimum 2 zrzuty ekranu (stan początkowy i stan po interakcji w badanym akcie) i osadź je w artefakcie Walkthrough.
5. **Sprzątanie**:
   - Zatrzymaj serwer `vite preview`.
