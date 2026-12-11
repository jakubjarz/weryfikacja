---
name: deploy-gh-pages
description: >-
  Validates Vite base path configuration, tests subdirectory production build,
  and verifies GitHub Actions deployment workflow for GitHub Pages. Use when
  configuring or updating Vite static deployment, asset URLs, or
  .github/workflows/deploy.yml. Don't use for runtime UI or WebGL debugging
  (use verify-mobile-act instead).
---

# Wdrożenie na GitHub Pages (Vite 8)

1. Sprawdź `vite.config.ts`: musi wspierać `base: process.env.VITE_BASE_PATH || '/'`.
2. Przeszukaj `src/` pod kątem sztywnych ścieżek zaczynających się od `"/assets/` lub `'/assets/` — zamień każdą na `assetUrl('assets/...')`.
3. Wykonaj testowy build podkatalogowy: `VITE_BASE_PATH=/test-repo/ npm run build`.
4. Sprawdź wygenerowany `dist/index.html` — wszystkie tagi `<script>` i `<link>` muszą zaczynać się od `/test-repo/`.
5. Zweryfikuj `.github/workflows/deploy.yml` względem oficjalnej dokumentacji Vite (`vite.dev/guide/static-deploy`): obecność `permissions: contents: read, pages: write, id-token: write`, `actions/upload-pages-artifact` i `actions/deploy-pages`.
6. Przypomnij użytkownikowi o jednorazowym ustawieniu w GitHub: `Settings → Pages → Source: GitHub Actions`.
