# ADR-003: Offline-First Android Chrome WebAPK Over Native Store App

- **Status:** Superseded by [ADR-005](005-capacitor-native-android-apk.md)
- **Date:** 2026-12-02

## Context
All target readers use Android devices and expect a home-screen icon, full-screen gesture navigation, Warm Paper / Espresso OLED theming, and reliable offline reading on rail commutes without Google Play Store registration fees (`$25`), `.apk` sideloading security warnings, or React Native / Kotlin build toolchains.

## Decision
Build Parallax as a static Vite + React 19 + TypeScript + Tailwind Progressive Web App (`vite-plugin-pwa` / Workbox) meeting Chrome's **WebAPK** installation criteria (`manifest.webmanifest`, maskable icons, `display: "standalone"`, and tiered Service Worker caching).

## Consequences
- **Positive:** Compiles natively via Chrome on Android into a signed launcher WebAPK; instant OTA updates via GitHub Pages; zero store review delays; works 100% offline once cached.
- **Negative / Trade-offs:** Relies on browser storage quotas (mitigated via 14-day automatic cache expiration).
