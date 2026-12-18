# Footprint — Android shell (Capacitor)

Capacitor's `BridgeActivity` hosts the web build in a `WebView`. Everything that has to work with the screen off, or that only the phone can do, is in one plugin, [`FootprintPlugin.kt`](app/src/main/java/io/github/notmehul/footprint/FootprintPlugin.kt). Its web side is `src/platform/native.ts`.

| | Where |
|---|---|
| Recording with the screen off: a foreground location service, its point store, the fix cadence, barometer heights | `tracking/` |
| Off-route and turn alerts, the same rules as the page's `navigation.ts` | `nav/` |
| Writing a finished activity to Health Connect, and the page Health Connect shows about privacy | `health/` |
| PMTiles and MBTiles files, copied in and read for the page | `maps/` |
| Saving a file with the system picker; GPX, KML and GeoJSON files opened with Footprint | `FootprintPlugin.kt` |
| Backup to a folder the person picks (shared with Habitual) | `FolderSyncPlugin.java` |

## Open & run

From the repository root, build the web app and copy it into this project:

```bash
npm ci
npm run sync            # vite build, then cap sync android
```

Then open this folder (`android/`) in Android Studio, or from the command line (JDK 21):

```bash
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:testDebugUnitTest # JVM unit tests
./gradlew :app:lintDebug         # Android Lint
./gradlew assembleRelease        # R8-minified release APK
```

A release is signed with the key in `keystore.properties` (copy `keystore.properties.example`) or the `FOOTPRINT_KEYSTORE…` environment variables; see `RELEASING.md`. Without them the release APK is unsigned.

> **App crashes on launch with `ClassNotFoundException: …MainActivity`?** The APK was built without the app's Kotlin code. This happens when `gradle.properties` sets `android.builtInKotlin=false`, which Android Studio's AGP Upgrade Assistant adds. The build now stops with an explanation instead; remove that line.
