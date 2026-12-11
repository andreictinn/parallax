# ADR-005: Native Android APK Packaging via Capacitor

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
While Chrome WebAPK provides zero-install distribution, a standalone native Android `.apk` (`com.andreictinn.parallax`) installed directly via `adb` offers an authentic Android application package without browser dependency, while still needing daily 05:30 UK updates without reinstalling the `.apk`.

## Decision
Wrap `web/dist` using **Capacitor** (`@capacitor/core`, `@capacitor/android`) into a native Android APK (`web/android/`). Inside the native Android runtime, `web/src/lib/api.ts` fetches fresh daily editions over HTTPS from GitHub Pages (`https://andreictinn.github.io/parallax/data/editions/`), caches them locally for offline reading, and falls back to bundled APK assets when offline.

## Consequences
- **Positive:** True standalone Android `.apk` installed directly on Pixel hardware over USB; 100% offline cold-boot; automatic daily briefing updates from GitHub Pages with zero `.apk` reinstalls; GitHub Pages web deployment remains unaffected.
- **Negative / Trade-offs:** Adds Capacitor dependencies to `web/package.json` and requires Android SDK + JDK 21 for local `.apk` compilation.
