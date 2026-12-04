# Portunus

[![Node.js CI](https://github.com/ralphv/portunus/actions/workflows/node.js.yml/badge.svg?branch=main)](https://github.com/ralphv/portunus/actions/workflows/node.js.yml)
[![Security: Aikido](https://img.shields.io/badge/security-Aikido-6551F3)](SECURITY.md#no-independent-audit)
[![License: AGPL-3.0](https://img.shields.io/github/license/ralphv/portunus)](LICENSE)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io%2Fralphv%2Fportunus-2496ED?logo=docker&logoColor=white)](https://github.com/ralphv/portunus/pkgs/container/portunus)
[![Release](https://img.shields.io/github/v/release/ralphv/portunus?sort=semver)](https://github.com/ralphv/portunus/releases/latest)

**Self-hosted, stateless, zero-knowledge secrets manager backed by your own Google Drive.**

Named after Portunus, the Roman god of keys, doors, and harbors.

Your secrets are encrypted **in your browser** — before anything touches the
network — and stored as a single file (`portunus.vault.json`) in your Google
Drive. The server brokers OAuth and proxies Drive calls; it never sees
plaintext, your master password, or your keyfile. No database, one stateless Docker
image.

![Portunus demo — sign in, create a vault, unlock with keyfile, add entries with site icons, SSO, 2FA codes and labels, then search and copy](docs/screenshots/demo.gif)

## Try the demo

### Live demo

**[demo.portunus-vault.app](https://demo.portunus-vault.app/)** runs the
same demo mode in your browser: stubbed sign-in and an in-memory vault, no
Google account. Don't put real secrets in it.

### Run it locally (Docker)

Demo mode on your own machine — stubbed sign-in and an in-memory
vault, no Google OAuth, no Drive account, nothing else to configure:

```bash
docker run --rm -p 3000:3000 -e PORTUNUS_DEMO_MODE=1 ghcr.io/ralphv/portunus:latest
```

Then open `http://localhost:3000` and click "Sign in with Google". Each
browser gets its own isolated in-memory vault (a visitor cookie), lost when
the container restarts. **Demo
mode is for trying the UI; use it nowhere near real secrets.**

## Features

- **Zero-knowledge server** — Argon2id + XChaCha20-Poly1305, all client-side
- **Password *and* keyfile required** — `KEK = Argon2id(password ‖ keyfile)`.
  A leaked password alone can't brute-force the vault; neither can the
  keyfile alone.
  Every password field (unlock, create, save confirmation, Security dialog)
  has a show/hide eye button. The unlock field also has an optional
  on-screen keyboard (keyboard icon; works on phones too): its keys
  are shuffled each time it opens, so a keylogger sees no keystrokes and
  click positions alone don't give the password away. Keys type at the
  caret and follow ⇧ as well as the physical Shift and Caps Lock. It doesn't protect
  against screen recording or malware that reads the page. Whether it's open
  is remembered per device.
  While an unlock runs, the card shows the keyhole emblem in a spinning
  ring and the real step it's on: "Fetching your encrypted vault", then
  "Deriving your key" (Argon2id is slow on purpose). A wrong password
  brings the form back with the error.
- **Master-password strength meter** — when you create a vault or change the
  master password, a live meter (powered by zxcvbn, scored on-device) rates
  the password and estimates its crack time, penalising ones built from your
  account email. A weak password (score below "Fair") is **soft-blocked**: you
  get a warning and the button turns into "Use weak password", so you can still
  proceed deliberately — the keyfile stays the second factor, and a hard wall
  would only push people toward predictable patterns.
- **Biometric unlock (optional)** — with `PORTUNUS_BIOMETRIC_UNLOCK=1`, a
  phone or laptop can unlock with its fingerprint, face or screen lock
  instead of the master password, once enabled on that device in Security
  (or from a one-time "Unlock with biometrics next time?" offer). A key
  derived from a WebAuthn passkey (PRF extension) together with the keyfile
  encrypts a copy of the vault key kept on that device only, so the keyfile
  is always required; the master password still works everywhere and is
  never stored. It's a convenience that loosens security (the device's own
  PIN or biometrics stand in for the master password there), so the master
  password remains the stronger choice. The check starts by itself when the page loads (not after Lock).
  Biometrics can also confirm a save
  (`PORTUNUS_BIOMETRIC_SAVE_CONFIRM=0` turns that off). "Remove biometric
  unlock" turns it off on a device; changing the master password turns it
  off on all of them — see [Biometric unlock](#biometric-unlock)
- **Per-device keyfile** — install in the browser or load per-session;
  Crockford-Base32 recovery code at creation
- **Google Drive storage** — the vault lives in a `Portunus Application`
  folder in your Drive; the app only ever sees files it created
  (`drive.file` scope)
- **Tamper-detected vault file** — the server signs every save with
  Ed25519, bound to that Drive file's id, and refuses to serve a Drive file
  whose signature is missing or wrong, or was made for a different file
  ("vault signature invalid — the file may have been tampered with");
  see [Vault signatures](#vault-signatures)
- **Two-factor vault delivery (optional)** — Security → "Enable two-factor
  authentication" (password re-entry, QR + manual key, confirm a code) makes
  the server ask for a fresh authenticator code on every unlock (including
  after a lock or reload) before it sends the vault to a browser; a failed
  unlock says "Wrong password, keyfile or two-factor code" without telling
  which one; "Disable 2FA" removes it. Gates the app's `/api/vault` delivery
  only — see [Two-factor vault delivery](#two-factor-vault-delivery)
- **Password manager UX** — multi-term search (press `.` to jump to the
  search box while no entry is open), colour-coded labels (each label
  keeps one colour everywhere) with one-click
  filters (the label input lists every existing label as a tap-to-add
  chip while it has focus; typing narrows the list, arrow keys walk
  it, Escape hides it), a sort selector for the entry list (vault order, name A–Z /
  Z–A, oldest/newest first, oldest/newest password — display only,
  remembered per device, never changes the vault), quick-copy (the email
  button is hidden when it matches the username), entry editor (username / email / password / URL /
  notes; an email-address username fills an empty email field when you
  leave it), password generator, a "duplicate?" warning when a new
  entry is for the same site (name or URL host) and reuses an existing
  entry's username/email, an SSO provider field (preset suggestions or
  free text) that marks accounts signed in via SSO with an
  `sso · provider` chip, and stray leading/trailing spaces in the
  name / username / email / URL fields highlighted in amber with a
  one-click trim; + Add is disabled while the new entry it opened is
  still blank, and a blank new entry is dropped when it's closed, so
  empty "Untitled" entries don't pile up
- **Entry metadata & password history** — per-entry created/updated
  timestamps, update count, and the last 5 previous passwords
- **Have I Been Pwned checks** — opt-in k-anonymity audit from the menu,
  plus an automatic check when you edit a password (toggleable in
  Settings); only the first 5 characters of the SHA-1 hash leave the
  browser, breached entries get a `pwned` label and highlight
- **Password strength meter** — zxcvbn scoring with crack-time estimate
  under every password field
- **Two-factor codes (TOTP)** — per-entry authenticator secrets, set by
  pasting the secret/`otpauth://` URI or scanning the QR setup image;
  live codes with a countdown (red when about to expire), copyable from
  both the entry editor and the collapsed row
- **Site icons** — brand icons next to entries, auto-detected from the
  entry's URL (or name) against ~260 bundled brand logos — nothing leaves
  the browser, unlike favicon services; logos are drawn in their brand
  colour (toned for contrast in light and dark; black-and-white logos stay
  neutral), unmatched entries get a coloured letter monogram, and each
  entry's icon can be overridden via a searchable picker in the editor
- **Service name autocomplete** — a new entry's name completes to a known
  service as you type ("Net" → "Netflix", Tab to accept; on touch screens,
  pick it from the browser's suggestion list), and its URL is filled in
  when the URL field is empty
- **Secrets rendered on demand** — passwords (current and previous) show as
  a fixed-length `••••••••` mask with no `<input>` holding them until you
  click to edit or "show"; the field re-masks when you click away, switch
  tabs, or after 30s idle. Secret inputs (vault passwords, TOTP seeds, the
  master password) never carry the plaintext in an HTML `value` attribute,
  so it stays out of DOM snapshots and CSS attribute selectors
- **Vault isolated in a Web Worker** — the keys and the decrypted vault live
  in a dedicated Worker; the page only holds names, usernames, URLs and other
  non-secret fields, and asks the Worker for a password or TOTP seed only when
  you reveal, edit or copy it. Locking terminates the Worker
- **Synced settings** — per-vault preferences stored inside the encrypted
  document, so they follow you across devices: the on-edit breach check,
  whether the browser/OS may offer to fill or save passwords
  (suppressed everywhere by default, including the unlock screen),
  Focus mode, which shows only the entry you're editing or adding until
  you press Done or Delete (on by default), whether losing window
  focus blurs and locks the vault like a hidden page (on by default), and
  whether search matches only entry titles and notes (off by default:
  search covers title, username, email, URL, notes, SSO provider and labels)
- **Offline mode** — the vault opens read-only from a cached ciphertext
  and recovers automatically when connectivity returns
- **Themes** — Material 3 (Material You) design with a light and a dark
  color scheme; System (the default) follows the device's light/dark
  setting, or pick Light or Dark — remembered per browser
- **Auto-lock** — visible countdown (5 minutes idle by default,
  `PORTUNUS_AUTO_LOCK_SECONDS`), pauses while you have unsaved changes;
  activity (mouse, keys, scroll) resets it. Lock right away with the lock
  button next to Save (it asks first if there are unsaved changes). When
  the timer (or the hidden-page lock) locks the vault, the next unlock in
  the same tab brings back the search and label filter you had; the Lock
  button, a reload or a new browser session starts with no filter (it's
  kept in memory only, never in browser storage)
- **Hidden-page lock** — when you leave the page (switch tabs or apps,
  minimise the window, turn the screen off, or just move focus to another
  window, the address bar or the phone's Recent apps screen), the vault
  is heavily blurred behind a lock badge ("Hidden while you're away") and
  taken out of the accessibility tree, so screen sharing, app-switcher
  thumbnails and screen readers see nothing readable. Come back within 30
  seconds (`PORTUNUS_HIDDEN_LOCK_SECONDS`) and it simply clears; stay away
  longer and the vault locks. Never locks with unsaved changes or while a
  file picker, passkey prompt or confirmation the app opened is up. The
  focus-loss part can be turned off in Settings ("Blur when the window
  loses focus")
- **Save protection** — re-enter your master password to save; conflict
  detection on concurrent writes. The Save button only appears once there
  are unsaved changes
- **Strict Content-Security-Policy** — `script-src 'self'` plus a
  per-request nonce and build-time hashes of the inline scripts (no
  `'unsafe-inline'`/`'unsafe-eval'` in production), `default-src`,
  `connect-src`, `style-src` and `form-action` limited to the app's own
  origin (plus Google for sign-in), `object-src 'none'`, `base-uri 'none'`,
  `frame-ancestors 'none'`; plus `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy` (no
  camera, microphone, location…; clipboard writes and passkeys same-origin
  only) and HSTS when served over HTTPS (`AUTH_URL` is `https://`)
- **Tamper-evidence (best-effort)** — every `<script>` on the page, including
  ones added later (watched by a `MutationObserver`), is compared against the
  hashes of the scripts emitted by the build; a runtime check also notices
  when security-critical browser builtins (the vault Worker channel, WebCrypto)
  have been monkey-patched. Either shows a non-blocking "Unexpected page
  modification detected" banner that suggests a separate, extension-free
  browser profile. This raises the cost of generic attacks but is **not** a
  defense against browser extensions, which run as peers of the page (see
  [Security model](#security-model))
- **Single Docker image** — Next.js standalone build, non-root, ~stateless;
  every variable can also be read from a file (`NAME_FILE`, for Docker /
  Kubernetes secrets) — see [Secrets from files](#secrets-from-files-_file)

## What it isn't

Portunus is a **personal** vault, by design — not a team or family password
manager.

- **No sharing between accounts.** Each user's vault is their own encrypted
  file in their own Google Drive, unlocked by their own password + keyfile.
  There is no central database or shared key infrastructure, so there is
  nothing to share entries *through* — and adding it would mean giving up the
  model below.
- **No multi-user administration** — no orgs, roles, shared folders, or
  admin recovery. If you lose your keyfile and recovery code, nobody
  (including the server operator) can get the vault back.

That trade-off is the point: **you own your data**, in your own Google
account, with no database to run, back up, migrate, or secure. The server is
stateless, and the only copy of your secrets is ciphertext in a Drive file
you control.

## Why Google Drive?

Reasonable first reaction for a privacy-minded self-hoster. The short answer:
Drive is a dumb pipe here, and it never holds anything but ciphertext.

**Google cannot read your vault.** Encryption and decryption happen entirely
in your browser. What lands in Drive is `portunus.vault.json` — an opaque
XChaCha20-Poly1305 envelope. Google stores bytes it cannot interpret, and so
does the Portunus server.

**Portunus cannot read the rest of your Drive.** The OAuth scope is
`drive.file`, which grants access only to files this app itself created. It is
not a "read your Drive" permission, and a compromised Portunus server cannot
silently widen it — broadening the scope would send you back through Google's
consent screen.

**What you get for it:** no database to run, secure, migrate, or back up. Your
vault inherits the durability, version history, and sync of storage you already
maintain — which, for a personal password vault, is a far better backup story
than a container volume you will forget to snapshot. The server stays
stateless; losing it costs you nothing but the time to start another one.

**If you still don't want Google in the loop:** that is a legitimate position,
and today it means Portunus is not for you. Storage sits behind a provider
interface ([`src/lib/store/store-interface.ts`](src/lib/store/store-interface.ts)),
so additional backends — S3-compatible, WebDAV, local disk — are a natural
contribution. If you want one, [open a discussion](https://github.com/ralphv/portunus/discussions);
it is the most likely next backend.

## Screenshots

| Vault creation — recovery code + keyfile download | Unlock — keyfile + password |
|---|---|
| ![Create vault](docs/screenshots/create-vault.png) | ![Unlock](docs/screenshots/unlock.png) |

| Unlocked vault — entry list & search | Expanded entry — edit fields |
|---|---|
| ![Entries](docs/screenshots/entries.png) | ![Entry editor](docs/screenshots/entry-edit.png) |

| Light scheme | Landing page |
|---|---|
| ![Entries, light scheme](docs/screenshots/entries-light.png) | ![Landing](docs/screenshots/landing.png) |

## Quick start (Docker Compose)

The fastest way to run Portunus is Docker Compose. Fill in the environment
values below (see [Configuration](#configuration)), then:

```yaml
# docker-compose.yml
services:
  portunus:
    image: ghcr.io/ralphv/portunus:latest
    ports:
      - "3000:3000"
    environment:
      AUTH_GOOGLE_ID: "your-google-client-id"
      AUTH_GOOGLE_SECRET: "your-google-client-secret"
      AUTH_SECRET: "generate-with-openssl-rand-hex-32"
      AUTH_URL: "http://localhost:3000"     # public origin when deployed
      PORTUNUS_SIGNING_PRIVATE_KEY: "see-vault-signatures-below"
      # PORTUNUS_ALLOW_MISSING_SIGNATURE: "1"  # only while migrating existing vaults
    restart: unless-stopped
```

> **Note:** if you keep this compose file inside a git repo, don't commit the
> real secret values — keep a placeholder version tracked, or use
> `env_file: .env` (gitignored) instead.

```bash
docker compose up -d
```

Then open `http://localhost:3000`.

### Building the image yourself

```bash
docker build -t portunus:latest .
# or: npm run docker:build
```

To run on a remote server, export and load:

```bash
docker save portunus:latest | gzip > portunus.tar.gz   # or: npm run docker:save
# copy to the server, then:
gunzip -c portunus.tar.gz | docker load
docker compose up -d                                  # compose file above, minus `build:`
```

## Configuration

Copy [`.env.example`](.env.example) to `.env` (or `.env.local` for dev) and
fill in:

| Variable | Required | Description |
|---|---|---|
| `AUTH_GOOGLE_ID` | yes | Google OAuth client ID |
| `AUTH_GOOGLE_SECRET` | yes | Google OAuth client secret |
| `AUTH_SECRET` | yes | Session encryption secret — `openssl rand -hex 32` |
| `AUTH_URL` | yes | Public origin, e.g. `https://vault.example.com` |
| `PORTUNUS_SIGNING_PRIVATE_KEY` | yes, unless signatures are disabled or in demo mode | Ed25519 private key used to sign/verify the Drive vault file: base64 of the DER-encoded PKCS#8 key, one line — see [Vault signatures](#vault-signatures) |
| `PORTUNUS_SIGNATURES_DISABLED` | no | `1` turns vault signatures off entirely: no key needed, the vault is stored and read as a bare envelope (default: off) |
| `PORTUNUS_ALLOW_MISSING_SIGNATURE` | no | `1` accepts legacy **unsigned** vault files during migration; a present but invalid signature is still rejected. Remove once every vault has been re-saved (default: off) |
| `PORTUNUS_HIBP_ON_EDIT` | no | `0` disables the silent Have I Been Pwned re-check on password edits entirely — the Settings toggle for it is hidden (default: on) |
| `DISABLE_OFFLINE_MODE` | no | `1` disables the offline mode feature entirely (default: off) |
| `PORTUNUS_BIOMETRIC_UNLOCK` | no | `1` turns on biometric unlock: a device can unlock with its fingerprint, face or screen lock instead of the master password, after the user enables it there (default: off) — see [Biometric unlock](#biometric-unlock) |
| `PORTUNUS_BIOMETRIC_SAVE_CONFIRM` | no | `0` makes saves always ask for the master password, even on a device with biometric unlock; otherwise biometrics can confirm a save (default: on; only applies with `PORTUNUS_BIOMETRIC_UNLOCK=1`) |
| `PORTUNUS_AUTO_LOCK_SECONDS` | no | Seconds without activity (mouse, keys, scroll, touch) before the vault auto-locks; a whole number from `1` to `86400`. An invalid value is logged and ignored (default: `300`, 5 minutes) |
| `PORTUNUS_HIDDEN_LOCK_SECONDS` | no | Seconds you may stay away from the page (hidden: other tab or app, minimised, screen off; or the window has lost focus) behind the blurred lock cover before the vault locks; a whole number from `0` (lock as soon as you leave) to `86400`. An invalid value is logged and ignored (default: `30`) |
| `PORTUNUS_KDF_TIME` | no | Argon2id iterations (time cost) for newly written vaults; a whole number from `1` to `16`. An invalid value is logged and ignored (default: `2`) — see [Tuning the key-derivation cost](#tuning-the-key-derivation-cost) |
| `PORTUNUS_KDF_MEM_MIB` | no | Argon2id memory per hash, in MiB, for newly written vaults; a whole number from `8` to `256`. An invalid value is logged and ignored (default: `128`) — see [Tuning the key-derivation cost](#tuning-the-key-derivation-cost) |
| `PORTUNUS_DEMO_MODE` | no | `1` enables demo mode with in-memory storage and stubbed sign-in; vault signing is skipped (default: off) |

### Secrets from files (`*_FILE`)

Any variable can be read from a file instead: set `NAME_FILE` to the file's
path and the Docker image's entrypoint loads its contents into `NAME` before
the server starts. This works for every variable ending in `_FILE`, so
secrets can come from Docker Compose / Swarm secrets or Kubernetes secret
mounts rather than plain environment values:

```yaml
services:
  portunus:
    image: ghcr.io/ralphv/portunus:latest
    environment:
      AUTH_SECRET_FILE: /run/secrets/auth_secret
      AUTH_GOOGLE_SECRET_FILE: /run/secrets/google_secret
      PORTUNUS_SIGNING_PRIVATE_KEY_FILE: /run/secrets/signing_key
    secrets: [auth_secret, google_secret, signing_key]
secrets:
  auth_secret: { file: ./secrets/auth_secret }
  google_secret: { file: ./secrets/google_secret }
  signing_key: { file: ./secrets/signing_key }
```

- Trailing newlines (LF or CRLF) are stripped; anything else in the file is
  kept as is.
- The container **refuses to start** if both `NAME` and `NAME_FILE` are set,
  or if the file is missing, unreadable or empty. The error names the
  variable and path, never the contents.
- The file must be readable by the container's non-root user (Docker
  secrets are, by default).
- `NAME_FILE` is resolved by the image's entrypoint only; with `npm start` or
  `npm run dev` outside Docker, set `NAME` (or use `.env.local`).

**The server refuses to start if any required variable is missing** — that
includes `PORTUNUS_SIGNING_PRIVATE_KEY` being unset or unparseable while
signatures are enabled.

`PORTUNUS_HIBP_ON_EDIT=0` stops the app from contacting
`api.pwnedpasswords.com` automatically whenever a password is edited. The
check is already k-anonymous — only the first 5 hex chars of the SHA-1
hash leave the client — but you may want it off when:

- Your policy forbids any third-party requests during secret handling
  (corporate/compliance environments, or you simply don't want an
  external service to see request timing/metadata from your users).
- The instance is meant for fully offline or air-gapped use.
- You prefer explicit consent — checks then only run from the menu's
  "Have I Been Pwned" audit, which stays available either way.

With `PORTUNUS_HIBP_ON_EDIT` on (default), each user can still turn the
on-edit check off for their own vault via the menu's **Settings** — the
preference is stored inside the encrypted vault document and syncs to
their other devices on save. Setting the variable to `0` hides that
toggle and disables the check no matter the saved preference.

### Tuning the key-derivation cost

The master password and keyfile are stretched into the vault's key with
**Argon2id**, deliberately slow and memory-hard work. Two knobs set how much
work each unlock does, and both are stored per-vault so they can be changed
later without breaking existing vaults:

- `PORTUNUS_KDF_MEM_MIB` — **memory** filled per hash (MiB). This is the main
  defence against cracking rigs: an attacker must provision this much fast
  memory for *every* guess they run in parallel, and GPU/ASIC memory is the
  scarce resource, so more memory throttles them hardest per millisecond of
  your own unlock time.
- `PORTUNUS_KDF_TIME` — **iterations** (passes over that memory): a plain
  linear multiplier, so `2 → 4` doubles the work.

**Why this slows an attacker.** Unlocking runs the KDF once; an offline
password-cracker runs it *per guess*. Raising either value raises the cost of
every guess by the same factor, so it stretches any brute-force attempt by
that factor — doubling the memory and the time together makes guessing roughly
4× slower. (Attackers only ever get this far if they also hold the keyfile;
without it, password-guessing is off the table. Raising the cost buys margin;
a high-entropy master password is what makes the attack hopeless.)

**The trade-off is your own unlock.** The same work runs client-side, in the
browser, on the **weakest device you unlock from** — usually a phone, where
Argon2id is several times slower than on a laptop. The defaults (`t=2`,
`128 MiB`) are around a second on a recent flagship phone and a couple of
seconds on a mid-range one. Raise them only as far as your **slowest** device
stays comfortable (don't calibrate to a flagship); values are capped at `t=16`
/ `256 MiB`.

Changes apply to **newly written** wraps. Existing vaults keep their stored
cost and unlock exactly as before; when you *raise* the target, each vault is
re-wrapped to the stronger cost on its next password-confirmed save, taking the
stronger value per dimension so a raise in one never lowers the other
(lowering the target never weakens a vault).

> **Biometric re-enrollment:** re-wrapping changes the vault header, and
> biometric device-unlock records are bound to it, so raising the cost
> invalidates every enrolled device's fingerprint/face unlock — each device
> re-enrolls (with the master password) on its next unlock. This only affects
> deployments that enabled `PORTUNUS_BIOMETRIC_UNLOCK`; the master-password and
> keyfile unlock is unaffected. Raising the default from 19 to 128 MiB means
> existing vaults re-wrap on their first password-confirmed save after the
> upgrade, so expect a one-time biometric re-enroll then.

### Biometric unlock

Optional, per device, and off unless the operator sets
`PORTUNUS_BIOMETRIC_UNLOCK=1`. A user then enables it on a device under
Security → *Biometric unlock* (master password, then the device's fingerprint,
face or screen-lock check), or from the one-time "Unlock with biometrics next
time?" offer after a password unlock on a device with a built-in sensor. On
that device the unlock screen leads with *Unlock with biometrics*, and the
save dialog offers *Confirm with biometrics* unless
`PORTUNUS_BIOMETRIC_SAVE_CONFIRM=0`. When the page loads, the check starts by
itself (once the tab is visible and focused); after *Lock* it waits for the
button, and on a two-factor vault it waits for the code. Browsers that only
allow WebAuthn after a tap (Safari on iOS) just show the button.

**How it works.** It uses a WebAuthn passkey with the PRF extension, which
releases a fixed 32-byte secret only after the device verifies the user. A key
derived from that secret **and the keyfile** (HKDF over both) encrypts a copy
of the vault's data key, and that record stays in the device's `localStorage`.
The keyfile is a required factor on this path too: the record can't be
decrypted without its bytes, just as the password path needs
`Argon2id(password ‖ keyfile)`. The vault file in Drive is not
changed: its data key is still wrapped by `Argon2id(password ‖ keyfile)`, so
the master password keeps working on every device. The master password is
never stored. Nothing new reaches the server.

**What changes on an enrolled device.** Unlocking there needs the device, its
installed keyfile (cryptographically, not just as a check), and its biometric
or screen-lock check. Records made before the keyfile became part of the key
(record version 1) are refused as stale: the device says biometric unlock
needs to be set up again, and the user enables it once more. Any check the
device accepts counts, including its PIN or pattern: a website can't require a
fingerprint specifically. Changing the master password, exporting the keyfile
and turning two-factor on or off still need the master password, and
two-factor still asks for its code.

**It loosens security: the master password is the stronger option.**
Biometric unlock is a convenience, and it trades one protection for a weaker
one. On an enrolled device the master password is no longer needed to open the
vault. What guards it there is the device itself and whatever unlocks it, and
that is often a 4–6 digit PIN or a pattern, far easier to guess or watch than a
strong master password. Anyone who can pass the device's check can open the
vault on that device: someone who knows its PIN, or someone whose fingerprint or
face is enrolled in the operating system. An encrypted copy of the data key
also stays on the device. Unlocking with the master password and keyfile keeps
the vault's full strength. If you turn biometric unlock on, use it only on a
personal device with a strong screen lock, and never on a shared one. The one
thing it does help with is not typing the master password where it could be
watched or logged.

**Turning it off.** *Remove biometric unlock* (Security dialog or unlock
screen, no password needed) deletes the device's record. *Remove key* does the
same. Changing the master password gives the vault a new data key, which turns
biometric unlock off on **every** device. Turning the flag off deletes any
records on the next visit. Phones and laptops with a fingerprint or face
sensor work, and so do FIDO2 security keys that support PRF (`hmac-secret`;
user verification is the key's PIN). Moving the app to another domain
(`AUTH_URL`) requires setting it up again.

### Vault signatures

Every save goes through the Portunus server, which signs the serialized
ciphertext envelope with Ed25519 and stores it in Drive as
`{ "version": 3, "payload": "<envelope>", "signature": "<base64>" }`. The
signature covers the payload **and the Drive file id**, so a signed file
copied over another vault file (yours or another account's) doesn't verify.
A new vault's file id is reserved before it is written (Drive
`files.generateIds`), so its very first save is already signed for that id.
On load the server verifies the signature before returning the envelope; if
it is missing or wrong, `/api/vault` answers `422 vault_signature_invalid`
with no contents and the app refuses to unlock ("vault signature invalid — the file may have been
tampered with"). The browser never sees the wrapper and does no signature
crypto — the offline cache is unchanged.

**Trust model.** Signing and verification happen only on the server, with a
key only the server holds (the public key is derived from it). This detects
edits to `portunus.vault.json` made outside Portunus — by someone with access
to your Google account or Drive, a sync client, or another tool — before the
vault is decrypted. It does not protect against a compromised Portunus server
(which holds the key and serves the client code), and since the signature
covers the file id and contents but no version, it does not stop someone
with Drive access from putting back an *older* copy of the same file this
server signed (rollback — a known limitation, see
[SECURITY.md](SECURITY.md#known-limitations)). Vault contents are already
authenticated by the cipher (XChaCha20-Poly1305 + AAD-bound header); the
signature adds an explicit server-side check of the whole file.

**Older signature formats.** Files signed before the file-id binding (no
`version` field) still open, and are re-signed in the bound format on their
next save — nothing to do on upgrade. Removing the `version` field from a
bound file doesn't turn it back into an older format: the old formats refuse
anything the new one could have signed.

### Two-factor vault delivery

Optional, per vault (Security → *Enable two-factor authentication*). The
server then serves the vault only after a valid RFC 6238 code (6 digits,
30 s step, ±1 step accepted; replays and repeated wrong codes are refused):
every unlock asks for a code, `POST /api/vault/unlock` checks it and sets
two `HttpOnly` grant cookies — a single-use one (60 s) that the next `GET
/api/vault` spends, and a session one that `PUT /api/vault` requires — and
`/api/vault` answers `401 totp_required` (or `totp_invalid` /
`429 totp_locked`) without them. Locking, reloading or signing out means the
next unlock needs a fresh code.

The unlock form re-checks a fresh code on every attempt and shows one
generic message for a wrong code and a wrong password or keyfile. That
keeps the form itself from confirming codes; the API response still differs
(the server checks only the code — the password never reaches it), so
the real limits on guessing codes are the signed-in Google session, replay
protection and the lockout after 5 wrong codes.

The TOTP secret is stored **outside the encrypted document**, in the signed
wrapper: `{ "version": 3, "payload": "<envelope>", "totp": { "secret":
"<base32>" }, "signature": "<base64>" }`. When a `totp` block is present the
signature covers the payload, the file id *and* the block, so it can't be stripped or swapped
without the file failing verification (`422 vault_signature_invalid`).

**Scope — know what this does and doesn't protect.** It gates the Portunus
server's delivery path only. The secret is **server-visible** (the server must
check codes), integrity-protected by the signature but not encrypted. Anyone
who can read `portunus.vault.json` in Drive directly still gets the
ciphertext and can attempt offline decryption — which still needs the master
password **and** the keyfile. Likewise, a device that has already cached the
vault for [offline mode](#features) (`localStorage`, on unless
`DISABLE_OFFLINE_MODE=1`) can unlock it offline, read-only, with the password
and keyfile and **no code** — the code is only asked when the vault is
fetched from the server. It protects against someone who has your
password and keyfile and can sign in to the app as you, but no access to the
code generator. Losing the authenticator locks the app out of your vault
until the block is removed — keep the manual key somewhere safe. To recover,
an operator can run with `PORTUNUS_SIGNATURES_DISABLED=1`, delete the `totp`
key from the Drive file, unlock and save once (the vault is stored unsigned),
then re-enable signatures with `PORTUNUS_ALLOW_MISSING_SIGNATURE=1` until the
next save re-signs it.

**Generate a key** (once per deployment; keep it as secret as `AUTH_SECRET`):

```bash
# 1. Create an Ed25519 private key (PEM, PKCS#8)
openssl genpkey -algorithm ed25519 -out portunus-signing.pem

# 2. Convert it to the env var format: base64 of the DER PKCS#8 key, one line
openssl pkey -in portunus-signing.pem -outform DER | base64 | tr -d '\n'
# → MC4CAQAwBQYDK2VwBCIEI…   (64 characters)
```

Put that one-line value in `PORTUNUS_SIGNING_PRIVATE_KEY`. A PEM value
(`-----BEGIN PRIVATE KEY-----…`) is rejected at startup with the conversion
command. Store `portunus-signing.pem` (or the value) somewhere safe:
vaults signed with a key can only be verified with that same key.

**Rolling it out on an existing install.** Vaults saved before this feature
are bare envelopes with no signature, which an enforcing server rejects.
Every save writes the signed format, so vaults migrate as they are re-saved:

1. Set `PORTUNUS_SIGNING_PRIVATE_KEY` **and** `PORTUNUS_ALLOW_MISSING_SIGNATURE=1`,
   then restart. Unsigned vaults still open (the server logs
   `[vault] accepted unsigned vault …` for each one); signed ones are
   verified as usual.
2. Have each user unlock and **save** their vault once (any change, then
   Save) — that writes the signed format.
3. Once the "accepted unsigned vault" warnings stop, remove
   `PORTUNUS_ALLOW_MISSING_SIGNATURE` and restart to enforce signatures.

> **Warning:** while `PORTUNUS_ALLOW_MISSING_SIGNATURE=1` is set, an unsigned
> file is accepted — so a tampered file with the signature stripped (a bare
> envelope) would be accepted too. Keep the migration window short. A file
> that *has* a signature is always verified, flag or not.

**Disabling / demo mode.** `PORTUNUS_SIGNATURES_DISABLED=1` turns the feature
off: no key is needed and new saves are bare envelopes; already-signed files
still open (the wrapper is removed without checking it).
`PORTUNUS_DEMO_MODE=1` skips signing the same way.

**Changing or losing the key.** Every signed vault fails verification under a
different key. To rotate: set `PORTUNUS_SIGNATURES_DISABLED=1`, re-save every
vault, then remove the flag and restart with the new key (saves made while
disabled are unsigned, so also set `PORTUNUS_ALLOW_MISSING_SIGNATURE=1` until
the vaults are saved again).

### Google OAuth setup (required once, per self-hoster)

1. Google Cloud Console → create a project → enable the **Google Drive API**
2. APIs & Services → OAuth consent screen → configure (External is fine for
   personal use; add yourself as a test user)
3. Credentials → Create OAuth client ID → **Web application**
4. Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`
   — plus `https://your-domain/api/auth/callback/google` when deployed
5. Copy the client ID/secret into your env file

The app requests only the `drive.file` scope — it can see just the files it
created, never the rest of your Drive.

## Deploying

- **`AUTH_URL` must match the public origin** — it drives OAuth callback
  URLs and cookie flags.
- **Serve it over HTTPS** (reverse proxy: Caddy, nginx, Traefik). The unlock
  flow uses WebCrypto, which browsers only allow in secure contexts — plain
  `http://` on a LAN will not work. The container itself speaks HTTP on
  port 3000; terminate TLS at the proxy.

## Security model

> ### ⚠️ On desktop, run Portunus in a dedicated, extension-free browser profile
>
> **Mobile browsers don't run extensions — desktop browsers do, and any
> installed extension can read your vault while it is unlocked.** A malicious
> (or compromised) extension runs as a peer of the page, outside every in-page
> defense, and can harvest your master password and secrets (this repo's
> [`attack-extension/`](attack-extension/) proves it). **On desktop, create a
> separate browser profile with no extensions installed and open Portunus only
> there** — this is the single most effective step you can take to minimize
> interference from extensions and other malicious actors. Prefer biometric/
> passkey unlock where available.

```
vault plaintext ──▶ XChaCha20-Poly1305 (random data key)
                        │
data key ──▶ wrapped by KEK = Argon2id(password ‖ keyfile_bytes)
                        │
envelope (ciphertext + wrapped key + kdf params) ──▶ Google Drive
```

- Argon2id parameters meet or exceed OWASP guidance (default 128 MiB, t=2,
  p=1; tunable per deployment and stored per-vault — see [Tuning the
  key-derivation cost](#tuning-the-key-derivation-cost))
- Header fields are bound as AEAD additional data — tampering with KDF
  params or the engine id fails decryption
- Per-save random nonces; envelope encryption allows engine rotation
- Unlock requires **both** the master password and the keyfile
- **The Drive file is signed server-side** (Ed25519, `src/lib/signing.ts`):
  a vault file whose signature is missing or wrong is refused before it
  reaches the browser — see [Vault signatures](#vault-signatures)
- **Optional two-factor delivery gate**: the server serves the vault only
  after an authenticator code; it gates `/api/vault`, not Drive access —
  see [Two-factor vault delivery](#two-factor-vault-delivery)
- **Keys and secrets stay in a Web Worker** (`src/workers/vault.worker.ts`):
  the page gets a redacted vault and fetches a secret only to reveal, edit or
  copy it; locking terminates the Worker. Script already running in the page
  can still ask the Worker for secrets — that is what the CSP below prevents.
- **Strict CSP is the primary script control**: `src/middleware.ts` sends
  `script-src 'self' 'nonce-…' 'sha256-…'` (hashes of the prerendered inline
  scripts, generated at build time), `default-src 'self'`,
  `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, plus
  nosniff, `no-referrer`, a restrictive `Permissions-Policy` and HSTS over
  HTTPS — details in [SECURITY.md](SECURITY.md).
  The browser blocks injected scripts before they run.
- **Runtime script self-check — tamper-evidence only, best-effort.** It
  flags `<script>` elements that aren't in the build's generated allowlist
  (`src/generated/script-integrity.ts`, see `scripts/script-integrity.mjs`)
  and same-origin chunks whose content no longer matches their build hash,
  with a non-blocking banner; it never removes or blocks anything. It targets
  page-level / supply-chain script injection. It does **not** stop browser
  extensions: content scripts run in an isolated world without adding
  `<script>` tags, and an extension (or any script already running on the
  page) can act before the check or patch `MutationObserver` /
  `querySelectorAll` / `fetch` to neutralize it. Malicious extensions remain
  out of scope — see [SECURITY.md](SECURITY.md).
- **Runtime native-API check — same best-effort tamper-evidence.** A sibling
  check (`src/lib/native-integrity.ts`) tests whether the builtins Portunus
  relies on — the vault Worker channel (`Worker.prototype.postMessage` and
  friends), WebCrypto and `crypto.getRandomValues` — are still native, since a
  malicious extension steals secrets by monkey-patching exactly these. A
  tier-1 patch raises the same banner (which recommends a separate,
  extension-free browser profile); tier-2 primitives that benign extensions
  also hook (clipboard, `fetch`, input accessors) are logged to the console
  only, so the banner stays trustworthy. The `attack-extension/` PoC in this
  repo demonstrates the attack this check is tamper-evidence for. It is **not**
  a defense: an extension can patch `Function.prototype.toString` or wrap a
  builtin in a `Proxy` to evade it. Extensions remain out of scope.

> **Keep your `portunus.key` file and recovery code safe.** The keyfile is
> per-device — losing all copies *and* the recovery code means the vault is
> unrecoverable. There is no password reset; that's the point.

**Portunus has not been independently audited.** See
[No independent audit](SECURITY.md#no-independent-audit) for what that means
and what to review — the full threat model, trust boundaries, and a file-by-file
audit map are in [SECURITY.md](SECURITY.md).

## Development

```bash
npm install
npm run dev          # dev server (needs .env.local)

npm test             # vitest — crypto, vault stores, vault session
npm run lint         # eslint
npm run build        # production build (standalone output) — two `next build`
                     # passes that generate src/generated/script-integrity.ts
                     # (CSP hashes + script allowlist; gitignored, never commit)
npm run full-smoke   # end-to-end browser smoke test vs the production Docker image
npm run full-smoke-with-screenshots  # same, saving a screenshot per step
```

Smoke tests (Playwright, demo mode) — setup, options and adding tests: see
[SMOKE.md](SMOKE.md).

### Demo mode

`PORTUNUS_DEMO_MODE=1 npm run dev` runs the full UI without Google OAuth or a
Drive account:

- "Sign in with Google" issues a stubbed session (`demo@portunus.local`) via
  a local credentials provider — no `AUTH_*` variables are required, and the
  startup env check is skipped.
- `/api/vault` uses `MemoryStoreProvider` (in-memory, per server process) instead of
  `GoogleDriveStoreProvider`; restart the server to start from an empty vault.
- Also honored in production builds — it's how the try-it-out Docker run works.

Vault storage is pluggable behind `StoreInterface` in `src/lib/store/`;
`factory.ts` picks the implementation, and `store-contract.test-helper.ts` is a
shared test suite every store runs.

### Recording the demo GIF and screenshots

```bash
npx playwright install chromium        # once
PORTUNUS_DEMO_MODE=1 npm run dev       # fresh server = empty vault
node scripts/record-demo.mjs           # BASE_URL defaults to http://localhost:3000
```

The script drives landing → sign-in → create vault → recovery code/keyfile →
unlock → add/search/copy entries in headless Chromium (plus one light-scheme
shot of the entry list), writes the PNGs in
`docs/screenshots/`, and converts the video to `docs/screenshots/demo.gif`
with `ffmpeg` (must be on `PATH`).

Devin environment setup is committed in `.devin/blueprint.yaml`; update it
alongside any changes to these commands.

Stack: Next.js 16 (App Router), TypeScript strict, Tailwind v4, Auth.js v5,
`hash-wasm` (Argon2id), `libsodium-wrappers` (XChaCha20-Poly1305).

## Contributing

Issues and PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) (dev setup,
conventions, Docker Hub publishing secrets), the
[Code of Conduct](CODE_OF_CONDUCT.md), and [CHANGELOG.md](CHANGELOG.md).
Report vulnerabilities privately per [SECURITY.md](SECURITY.md), which also
documents the threat model and what to audit. Please don't post vault contents, keyfiles, or
recovery codes in issues — and never commit `*.key` or `.env*` files (both
are gitignored).

## Use of Gen AI

With over 30 years of software engineering experience, I architected this solution end-to-end and utilized generative AI to write most of the implementation code.

## License

[AGPL-3.0](LICENSE) — self-host it, fork it, but if you offer a modified
version as a hosted service you must share the source.
