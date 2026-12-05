# Android Release Readiness & Build Specification (`docs/releases/ANDROID_READINESS.md`)
> Configuration, build, test, signing and release reference for the GaussBoard Android APK, including the native-to-web bridge contract.

## 1. Architectural Overview
GaussBoard for Android is a hybrid native Kotlin plus Android System WebView application that runs fully offline, with no accounts, telemetry, or cloud dependencies.

```mermaid
flowchart TD
    classDef shellNode fill:#1d4ed8,stroke:#1e3a8a,color:#ffffff
    classDef engineNode fill:#0f766e,stroke:#115e59,color:#ffffff
    classDef bridgeNode fill:#b45309,stroke:#78350f,color:#ffffff

    subgraph NativeShell["Native Shell (android/app)"]
        A1[MainActivity: insets and fonts]:::shellNode -->|"loads board protocol"| A2[NativeBridge: origin-restricted bridge]:::shellNode
        A3[BoardStorage: private app storage]:::shellNode -->|"SAF document access"| A4[BridgeFiles: import and export]:::shellNode
        A5[BoardMirror: external folder backup]:::shellNode -->|"Wi-Fi UDP and TCP"| A6[SharingService: LAN sync]:::shellNode
    end
    subgraph CoreEngine["Core Engine (src/)"]
        B1[Canvas 2D editor]:::engineNode -->|"gesture events"| B2[Interaction state machine]:::engineNode
        B3[Circuit solver]:::engineNode -->|"live meters"| B4[Math studio]:::engineNode
        B5[Spaced repetition]:::engineNode -->|"card scheduling"| B6[Audio-ink sync engine]:::engineNode
    end
    A2 <-->|"window.board contract"| B1

    subgraph Legend["Legend (Color Guide)"]
        L1[Blue = native Kotlin shell]:::shellNode
        L2[Teal = shared JavaScript engine]:::engineNode
        L3[Amber = bridge boundary]:::bridgeNode
    end
```

* **Shared Core:** The Gradle `:app:mergeReleaseAssets` task copies the whole pure-JavaScript codebase from `src/` into the Android asset bundle, so every EE, STEM and gesture feature runs unchanged inside the WebView.
* **Min SDK:** 26 (Android 8.0 Oreo)
* **Target / Compile SDK:** 36
* **Gradle:** 8.13 with the Kotlin DSL (`build.gradle.kts`)

## 2. Platform Parity Fixes Held in the Repository

1. **Font CDN bases** — `android/app/src/main/java/com/gazboard/app/MainActivity.kt :: FONT_SOURCES` routes CJK web-font downloads through this repository's jsDelivr and raw GitHub paths instead of upstream.
2. **Release update endpoint** — the in-app update check in `android/app/src/main/java/com/gazboard/app/MainActivity.kt :: MainActivity` queries the releases API for this repository and identifies itself with a GaussBoard user agent.
3. **Native file format parity** —
   * `android/app/src/main/java/com/gazboard/app/MainActivity.kt :: Board.gaussboard` accepts `.gaussboard`, `.gazboard`, and `.openboard` for SAF import and export, defaulting the suggested name to the current extension.
   * `android/app/src/main/java/com/gazboard/app/BridgeFiles.kt :: normalizeBoardDuplicateName` normalizes de-duplicated names such as `Lesson.gaussboard (1)` back to `Lesson (1).gaussboard`.
4. **App name and branding** — `android/app/src/main/AndroidManifest.xml :: android:label` sets the launcher label to GaussBoard.
5. **Storage folder mirroring** — `android/app/src/main/java/com/gazboard/app/BoardMirror.kt :: gazFolder` creates and detects a `GaussBoard/` folder on device storage while remaining compatible with existing `GazBoard/` folders.

## 3. Automated Verification Commands

From the repository root:
```bash
# Android Node adapter and bridge tests
node --test test/android-*.test.js

# 100% i18n parity across all 7 locales
node scripts/i18n-check.js

# Active feature smoke suite
node scripts/smoke.js --new-features
```

From the `android/` directory (requires JDK 17 and Android SDK 36):
```bash
# Test network sync, assemble and lint the debug APK
./gradlew :sync:test :app:assembleDebug :app:lintDebug

# Output APK path
# android/app/build/outputs/apk/debug/app-debug.apk
```

## 4. Production Release Workflow & Signing

Production APKs are compiled in the cloud through GitHub Actions so builds stay reproducible and hermetic without polluting a local toolchain.

### Required Repository Secrets
Under **Settings → Secrets and variables → Actions** in `Mostakim2005/GaussBoard`:

| Secret Name | Value Description |
| :--- | :--- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded production `.jks` / `.keystore` private key file |
| `ANDROID_KEYSTORE_PASSWORD` | Password protecting the keystore file |
| `ANDROID_KEY_ALIAS` | Alias of the signing key inside the keystore |
| `ANDROID_KEY_PASSWORD` | Password protecting the specific key alias |

### Cutting a Release Tag
The automated build is defined in `.github/workflows/android-release.yml`:
```bash
# Tag format: android-<version>-v<build_number>
git tag android-6.9.3-v1
git push origin android-6.9.3-v1
```

Android release tags must start with `android-` and never `v`, so they can never collide with desktop portable releases.
