# ADR-001 — Tauri v2 with Angular standalone and signals

- Status: Accepted (2026-12-08)

## Context
The user already scaffolded a Tauri v2 + Angular 22 project. compressor.js is a browser library that needs Canvas, `File` and `Blob`.

## Decision
Keep Tauri v2 and Angular (standalone components, signals for state, no NgModule, no NgRx). Run compression in the WebView, not in Rust.

## Consequences
- Small binary, no Chromium bundling (unlike Electron).
- Canvas behaviour depends on the system WebView (WKWebView / WebView2 / WebKitGTK): encoder support must be detected (see ADR-003).
- Business logic stays in TypeScript, Rust stays near-empty.
