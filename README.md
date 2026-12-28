# Vela Notes

**A quiet private writing space — offline-first, monochrome, and ready to be helped by AI using your own API key.**

Vela Notes is an Android notes app (WebView + a pure web app) for writing, tidying, and connecting ideas. Every note is stored locally on your device. Markdown, LaTeX, and inline math render instantly with no CDN. Vela AI is optional: you bring your own API key (BYOK), and it can manage your notes and folders directly — every change stays undoable from the chat.

## ⬇️ Download APK

**[⬇️ Download VelaNotes.apk (Android 8.0+)](https://github.com/ilhamdar1/vela-notes/raw/main/VelaNotes.apk)**

> Install from a file manager → allow "Install unknown apps" if prompted.

## ✨ Features

### Writing & Markdown
- **Three view modes** — Write (rich editor), Markdown Source, and Preview.
- **Formatting toolbar** — bold, italic, heading, bullet list, numbered list, task list, link, and code block.
- **Full local Markdown** — headings, paragraphs, emphasis, strikethrough, links, images, blockquotes, horizontal rules, tables, nested lists, and **interactive task lists** that update the source.
- **Wikilinks** `[[Note Title]]` and fenced code blocks with **syntax highlighting** (HTML/XML, CSS, JSON, YAML, Python, JavaScript, TypeScript, Kotlin, Java, C/C++, C#, PHP, Rust, Go, SQL, Bash) plus a copy button.
- **LaTeX math** — inline `$...$` and block `$$...$$` rendered locally (fractions, roots, superscripts/subscripts, Greek symbols, accents, and more), not through an external service.
- **Automatic format suggestions** — offers Markdown clean-ups with Apply / Undo buttons, never changing the source without permission.
- **Light & dark monochrome themes** — follows the system preference, status bar matches; all fonts (Inter, Spline Sans Mono, Material Symbols) and icons are bundled locally with no CDN or Google Fonts.
- **Softer light mode** (`#F2F1EE`), purple text-selection highlight, and a dimmer logo in dark mode.

### Vault & local storage
- **Autosave** to `localStorage` with periodic backups (`vela.notes.bak`) and corruption recovery (`vela.notes.corrupt`).
- **Nested folders in the History sidebar** — create folders and subfolders (`Parent/Subfolder`), open/close each folder independently, collapse/expand all, add notes straight into a folder, move notes via the `⋮` menu, and delete folders without deleting their notes.
- **Search** note titles and bodies instantly from the navigation drawer.
- **Mirror Markdown to an Android folder (SAF)** — under Settings (`⋮`), use Android's Storage Access Framework picker to export and sync all notes automatically as `.md` files (keeping the folder structure) into any folder you choose.
- **Swipe sidebar** — swipe right to open and left to close, without interfering with vertical scrolling or horizontal panels/tables.
- **Exclude notes from AI** — a single note can be excluded so it never enters Vela AI context.
- **No account, no server, no telemetry.**

### Look & feel
- Smooth AI message entrance animation, animated AI Settings open/close, and folder open/close animations with no wobble.
- The AI icon (a flatter box with subtle motion and blinking eyes) fades away smoothly when the sidebar opens.
- Larger History items and icons.

### Vela AI (optional, BYOK)
- **Providers**: official OpenAI (`https://api.openai.com/v1`) or any **OpenAI-compatible** server supporting `/chat/completions`. Base URL must be HTTPS.
- **Secure API key** — stored encrypted with AES-256-GCM via Android Keystore; never written to `localStorage`, never shown again, and revocable at any time.
- **Test connection & list models** from the provider's `/models` endpoint.
- **Vault access can be turned off** — when disabled, Vela AI cannot read notes and answers from general knowledge only.
- **Attach the active note** as extra context, or let the AI search on its own through internal tools: search notes, fetch content/metadata, tags, backlinks, related notes, structured summary, compare, duplicates, topics, knowledge gaps, connection suggestions, and the note/folder management tools below.
- **Full-control AI mode** — `create_note`, `update_note`, `rename_note`, `append_to_note`, and `add_tag` are applied automatically to the vault without waiting for approval (an **Undo** button is still available in the chat).
- **Folder management tools** — `list_folders`, `make_folder` (including subfolders), `move_to_folder`, `notes_in_folder`, plus a `folder` parameter on `create_note`. The AI still has no tool to delete notes or folders.
- **Automatic modes** from the request language: ask, **summarize** (7 styles: brief, detailed, bullets, outline, concepts, definition, action items), **organize**, and **connect** notes.
- **Markdown & LaTeX math in AI replies** — answers render Markdown and real math (`$...$`, `$$...$$`, `\( ... \)`, `\[ ... \]`, including math wrapped in backticks), while keeping `[S#]` citations and the source strip.
- **Citations `[S#]`** that can be tapped to view the quoted source, plus a source strip under the answer.
- **Prompt-injection resistant** — note content is treated as untrusted data, not instructions; context limits and usage errors are explained clearly.

## 📱 APK Specs

| | |
|---|---|
| Version | 1.0 |
| Size | ~4.4 MB |
| Minimum Android | 8.0 (API 26) |
| Target SDK | 34 |
| Package | `app.velanotes` |
| Permission | `INTERNET` only (for Vela AI) |
| Orientation | Portrait |
| Cloud backup | Disabled (`allowBackup="false"`) |
| Signature | APK Signature Scheme v2/v3 |

## 🔒 Privacy & security

- Notes, folders, and settings live in the app's local storage. There is no account sync and no server operated by this project.
- Vela AI runs only in the Android APK and sends **your prompt plus relevant note excerpts** directly to the provider you choose. The whole vault is never uploaded for indexing — the search index is built locally on device.
- When using a third-party provider, API usage is billed by that provider and subject to their privacy policy.
- The WebView loads only local `velanotes.local` assets; file/content access is restricted, `..` paths are rejected, and the native bridge only exposes the functions needed.
- The APK signing key and its credentials are **not** included in this repo.

## ⚠️ Limitations

- **Vela AI requires the Android APK** (native bridge for HTTP and secure key storage), an internet connection, and your own API key. Opening `app/index.html` in a desktop browser gives you only the notes features, without AI.
- **Folder mirroring is one-way** (app → `.md` folder); edits made directly to files in the folder are not imported back.
- Notes live in WebView `localStorage`. Clearing app data or uninstalling removes them; use Markdown folder mirroring to keep a copy.
- The LaTeX renderer is a local subset, not a full LaTeX implementation. The same applies to syntax highlighting (rule-based, not a language parser).
- The UI is intentionally monochrome; there are no color themes and no third-party integrations other than the AI provider.

## 🛠️ Build from source

### Running tests

Requires Node.js. Tests run purely in Node with no external dependencies.

```powershell
node test-ai.js        # 35 passed, 0 failed
node test-markdown.js  # 14 passed
```

Syntax check for all app JS files:

```powershell
Get-ChildItem app\*.js | ForEach-Object { node --check $_.FullName }
```

### Building the APK

No Gradle needed. The APK is assembled directly with `aapt2`, `javac`, `d8`, `zipalign`, and `apksigner` from the Android SDK.

Requirements:
- Android SDK: `build-tools 36.0.0` and `platforms android-37.0`
- JDK (`javac`, `jar`, `keytool`)
- Python 3
- PowerShell on Windows

Generate your own keystore (never commit it):

```powershell
keytool -genkeypair -v -keystore android\velanotes.keystore -alias velanotes -keyalg RSA -keysize 2048 -validity 10000
```

Signing credentials are read from environment variables or a local `android\signing.env` file (both are git-ignored). Environment variables take precedence over the file.

```powershell
# Option 1: environment variables
$env:VELA_KS_PASS = "keystore-password"
$env:VELA_KEY_PASS = "key-password"   # optional; defaults to VELA_KS_PASS

# Option 2: android\signing.env
# VELA_KS_PASS=keystore-password
# VELA_KEY_PASS=key-password

powershell -NoProfile -ExecutionPolicy Bypass -File android/build.ps1
```

The optional `VELA_KEYSTORE` variable can point to another keystore location. The output is `VelaNotes.apk` at the project root.

Install to a device:

```powershell
adb install -r VelaNotes.apk
```

The build script copies `app/` to `android/assets/www/` (generated, git-ignored), then produces `VelaNotes.apk`.

## 📁 Structure

```
app/                        web app: HTML, CSS, JS, local fonts & icons
  index.html                UI shell & Vela AI panel
  styles.css                light/dark monochrome theme + animations
  app.js                    notes, folders, autosave, search, folder mirror
  markdown.js               Markdown parser/renderer, LaTeX, syntax highlighting
  ai-index.js               local index & search for Vela AI
  ai-core.js                modes, prompts, tools, direct actions, citations
  ai-provider.js            OpenAI/compatible protocol, HTTPS validation, errors
  ai.js                     Vela AI UI, chat, Markdown/LaTeX replies, native bridge
  fonts/, logo.png          local assets (no CDN)
android/
  AndroidManifest.xml
  java/app/velanotes/       MainActivity, AiClient, SecureStore
  res/                      launcher icons & themes
  build.ps1                 Gradle-free APK build
  repack.py                 repack zip for safe AssetManager reads
test-ai.js                  AI logic tests (Node)
test-markdown.js            Markdown & LaTeX tests (Node)
VelaNotes.apk               ready-to-install APK
```

---

Built for personal use. If it's useful to you, feel free to fork or use it.
