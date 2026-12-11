# ADR-005: Native Android APK Packaging via Capacitor

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
Parallax targets a standalone native Android `.apk` (`com.andreictinn.parallax`) installed directly via `adb` for an authentic Android application package without browser or WebAPK dependency, while still receiving daily 05:30 UK updates without reinstalling the `.apk`.

## Decision
Wrap `web/dist` using **Capacitor** (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/browser`, `@capacitor/status-bar`, `@capacitor/haptics`) as a **standalone Android-only APK** (`web/android/`), de-scoping the `vite-plugin-pwa` / Workbox WebAPK layer (superseding ADR-003). Inside the Android runtime, `web/src/lib/api.ts` renders cached/bundled editions immediately and refreshes daily editions over HTTPS from GitHub Pages (`https://andreictinn.github.io/parallax/data/editions/`).

## Consequences
- **Positive:** Single standalone Android `.apk` installed directly on Pixel hardware over USB; 100% offline cold-boot; instant cache-first startup with background daily updates from GitHub Pages; native hardware Back button, Chrome Custom Tabs, status bar theming, and haptics; no Service Worker / WebAPK dual-runtime complexity.
- **Negative / Trade-offs:** Adds Capacitor core + official plugins to `web/package.json` and requires Android SDK + JDK 21 for local `.apk` compilation.
