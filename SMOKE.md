# Smoke tests

End-to-end browser tests (Playwright) that run the app in
[demo mode](README.md#demo-mode): stubbed sign-in and an in-memory vault, so
no Google account or secrets are needed.

The tests cover every feature in the README's Features list that a demo-mode
browser can reach (see [Not covered](#not-covered) for the rest). One run
creates a vault and works through the features in order on the same page.
A run fails on any page error, console error, CSP violation or unexpected
HTTP error. When a run fails, a screenshot and the page HTML are saved and
their paths printed.

The runs are hermetic. Have I Been Pwned lookups go to a stub of the range
API (`scripts/smoke/network.mjs`), never to the real service. The stub
reports the password `password` as seen 1,234 times and everything else as
not found.

## Test cases

Defined in `scripts/smoke/tests/*.mjs` (one module per feature group) and run
in the order `scripts/smoke/tests.mjs` lists them. Each step depends on the
ones before it, and the first failure stops the run. Keep this table in sync
when you change the tests.

| # | Step | README feature | Actions → passes when |
|---|---|---|---|
| 0 | precheck | — | The runner's unauthenticated `GET /api/vault` answers `{"error":"vault_not_found"}`, i.e. a demo-mode server is listening (Google mode would answer 401). |
| **core** | | | |
| 1 | sign in | — | Install the Pwned Passwords stub and the request log, open `BASE_URL`, click "Sign in with Google" → "Create your vault" appears. |
| 2 | create vault | Per-device keyfile, Master-password strength | Both password fields have a show/hide eye that reveals and masks only that field. A weak master password ("password") shows the strength meter reading "Very weak" and Continue is soft-blocked — a warning appears, the keyfile step does not, and the button becomes "Use weak password"; a stronger password clears the warning and override. Then password twice, Continue, note the recovery code, download `portunus.key`, leave "Also install…" unticked, Create vault → the vault opens. |
| 3 | add entry | — | "+ Add", Name "Smoke entry", Username, Generate, Done → no browser error. |
| 4 | save | Save protection | Save, master password, "Save to Drive" → Save turns disabled (nothing left unsaved). |
| 5 | offline cache after save | Offline mode | Cache on: `localStorage["portunus.vault.cache"]` holds the vault without the entry's name (ciphertext). Cache off: empty, and a stale entry is planted for step 9. |
| 6 | reload + unlock with keyfile | Password *and* keyfile | Reload, password, pick the keyfile file → "Key … loaded", the vault opens, and the keyfile is installed (the unlock checkbox defaults on). |
| 7 | entry persisted | Google Drive storage (demo store) | "Smoke entry" survived save → reload → decrypt. |
| 8 | unlock shows its progress; a wrong password brings the form back | Unlock progress, Password *and* keyfile | Lock + reload; the vault download is held: a wrong password → the overlay over the unlock card shows "Unlocking your vault…" and "Fetching your encrypted vault"; released → "Wrong password or keyfile.", the overlay is gone and the form is back. Steps shown: fetching, then deriving the key. The right password reuses the download, so the only step is "Deriving your key", and the vault opens with no overlay left. |
| 9 | offline cache after unlock | Offline mode | Same as step 5; cache off: the stale entry is gone. |
| 10 | second create is refused | — | `PUT /api/vault` without `fileId` → `409 {"error":"vault_exists"}`. |
| 11 | refused create keeps the vault and keyfile | — | Force the create screen (`GET /api/vault` → 404 via `page.route`), create with install ticked → "A vault already exists…", the installed keyfile is unchanged, and the real vault still unlocks. |
| **keyfile** | | | |
| 12 | wrong password is refused | Password *and* keyfile | Lock, reload (the installed key loads by itself, "Signed in as demo@portunus.local"), wrong password → "Wrong password or keyfile." |
| 13 | master password stays out of the DOM | Secrets rendered on demand, Password *and* keyfile | The filled password input has no `value` attribute and the password isn't in the page HTML; "Show password" turns it into a text input (still not in the HTML), "Hide password" masks it again. |
| 14 | wrong keyfile is refused | Password *and* keyfile | Pick the keyfile of the refused second vault, right password → "Wrong password or keyfile." |
| 15 | remove key from the unlock screen | Per-device keyfile | Reload, "Remove key from this browser" → "Choose portunus.key…" and `localStorage["portunus.keyfile"]` is empty. |
| 16 | unlock with recovery code | Per-device keyfile | "Restore from recovery code instead", the code from step 2 → "Key <kid> loaded", unlock, the keyfile is installed again. |
| 17 | installed keyfile unlocks without the file | Per-device keyfile | Lock, reload, password only → the vault opens. |
| 18 | remove key from the menu | Per-device keyfile | Menu → Remove key → storage empty; after lock + reload the file picker is back; unlock with the file. |
| 19 | on-screen keyboard enters the password | Password *and* keyfile | Lock, reload, the keyboard icon opens the on-screen keyboard: the password field gets `inputmode="none"` (no phone keyboard), 36 letter/digit keys, "Shuffle keys" reorders the same keys; the password plus `Q~` entered by clicking keys only (Shift, Symbols, Space), two Backspaces → the field holds the password; with the caret at the start a key types there and Backspace deletes it; Backspace after a typed emoji removes all of it; holding physical Shift upper-cases the keys and what a click types, back to lower case when released; a key event reporting Caps Lock on upper-cases the keys, off lowers them (Playwright can't click with Caps Lock on); the field still has focus, no `value` attribute and the password isn't in the page HTML; unlock. |
| 20 | on-screen keyboard remembered per device | Password *and* keyfile | Lock, reload → the keyboard is open again (`localStorage["portunus.onscreen-keyboard"]` = `open`); Done closes it, drops `inputmode` and the flag; reload → it stays closed. |
| 21 | on-screen keyboard fits a phone | Password *and* keyfile | Open it at 390×844, 393×852 and 412×915, on both key pages: no sideways scroll, every key on screen and at least 28×40 px; Done, restore the viewport, unlock with the installed key. |
| **entries** | | | |
| 22 | entry editor fields | Password manager UX | Add "GitHub" with username `octocat@example.com`; leaving the field fills an empty Email; URL, notes and a "dev" label. |
| 23 | password generator and strength meter | Password manager UX, strength meter | Generate → the field is masked, the meter shows "Strong"/"Excellent" (≥ 4/5) and "… to crack". |
| 24 | site icon from the URL | Site icons | The GitHub row shows the GitHub logo; the picker says "Auto (GitHub)". |
| 25 | service name autocomplete | Site icons | New entry: typing "Net" in Name shows "flix" as ghost text; Tab → "Netflix" and the empty URL becomes `https://netflix.com`; with a URL already set, "spot" + Tab → "Spotify" and the URL is kept; on a touch screen there's no ghost text, Name offers the `service-names` list instead and picking "Netflix" fills the empty URL, while typing "Google" leaves it empty until the field is left; Delete. |
| 26 | SSO provider chip | Password manager UX | Add "Notion" with SSO provider "Google" and a "work" label → "sso · Google" chip. |
| 27 | stray spaces highlighted and trimmed | Password manager UX | Name "  Spacey  " → "2 leading spaces · 2 trailing spaces", "trim" → "Spacey". |
| 28 | monogram and icon override | Site icons | An unmatched name gets a letter monogram and "Auto"; pick GitLab in the searchable picker → the row shows the GitLab logo. |
| 29 | duplicate warning | Password manager UX | A new "GitHub" with the same username → "duplicate?" chip and "You already have GitHub…"; Delete removes it. |
| 30 | + Add off while the new entry is blank | Password manager UX | No entry open → + Add enabled; + Add → a blank entry and + Add disabled, with the hint "Fill in or close the new entry before adding another"; a typed name enables it, clearing the name disables it again; deleting the blank entry enables it; a blank entry closed with Done, or collapsed from its row header, is dropped and + Add is enabled; "Draft" closed stays listed (unsaved), then Delete. |
| 31 | existing labels listed in the label input | Password manager UX | New entry: no "Existing labels" list until the label input has focus; then every label ("dev", "work") as a dashed "+" chip; clicking "dev" adds it, removes it from the list and keeps focus in the input; ArrowDown reaches the "work" chip and Enter adds it, focus comes back; chips aren't tab stops (`tabindex="-1"`); Escape hides the list and keeps focus; typing "wo" → "Matching labels" with only "work"; "zzz-new" → no list, "Press Enter to add …"; leaving the input hides the list; Delete. |
| 32 | save new entries | — | Save. |
| 33 | multi-term search, . to focus | Password manager UX | Unfocused, the search box says "Search entries (press . to focus)…"; "." elsewhere focuses it (nothing typed, placeholder back to "Search entries…"), but not while an entry is open or when typed into a field; "git octo" → only GitHub ("1 entry"); "google" finds Notion by SSO provider; "octo notion" → "No entries match your search." |
| 34 | label filters | Password manager UX | Filter chip "work" → Notion; + "dev" → nothing (labels combine with AND); Clear; label chips are colour-coded ("work" and "dev" get different colours), the GitLab icon is brand-tinted while GitHub's keeps the text colour, and the letter avatar is coloured; the open editor's "dev" chip and the icon picker's GitLab icon match the row; in Dark the chips still differ and change colour, the GitLab tint is re-toned (neither the light value nor the text colour), GitHub keeps the text colour and the avatar stays coloured; back to System; a row's own label chip filters too. |
| 35 | sort order, remembered per device | Password manager UX | Name A–Z, oldest first and Name Z–A reorder the list; the choice is in `localStorage["portunus.entry-sort"]` and survives a reload; back to Vault Order. |
| 36 | quick copy | Password manager UX | The collapsed row's user / email / pass buttons put the right values on the clipboard (the password matches what "show" reveals); no email button while the email equals the username, shown again once the email is changed. |
| **secrets** | | | |
| 37 | passwords masked until revealed | Secrets rendered on demand | Open GitHub: a fixed `••••••••` mask, no password `<input>`, password not in the HTML; "show" → `type="text"`, no `value` attribute, still not in the HTML. |
| 38 | re-masks when focus leaves the field | Secrets rendered on demand | Click Name → masked again. |
| 39 | re-masks after 30 s idle | Secrets rendered on demand | Show, wait 31 s → masked. |
| 40 | vault worker ends on lock | Vault isolated in a Web Worker | A dedicated Worker runs while unlocked; Lock terminates it. |
| **history** | | | |
| 41 | password changes are recorded on save | Entry metadata & password history | Add "History entry", then change its password 6 times, saving each ("Password changed — history updates when you save."). |
| 42 | item history | Entry metadata & password history | Item History: a created time, "(… ago)", "Password updates" = 6, "Previous Passwords (5)" holding the 5 newest old passwords, newest first. |
| **hibp** | | | |
| 43 | breach check on password edit | Have I Been Pwned checks | Add "Weak entry" with password `password` → "Very weak", "Seen 1,234 times in breaches…", a `pwned` label and chip. |
| 44 | only a 5-character hash prefix is sent | Have I Been Pwned checks | Every request so far is `/range/<5 hex>`, carries `Add-Padding: true`, and has no cookie or referrer. |
| 45 | on-edit check can be turned off | Have I Been Pwned checks, Synced settings | Settings → untick "Have I Been Pwned on edit", give Notion the same password → no request, no chip. |
| 46 | breach audit from the menu | Have I Been Pwned checks | Menu → Have I Been Pwned → "4 / 4 checked", "1 of 4 passwords found in breaches" (the shared password is checked once); Notion is now marked, GitHub isn't. |
| 47 | breach results and setting saved | — | Turn the setting back on, Save. |
| **entry-totp** | | | |
| 48 | two-factor code from a pasted secret | Two-factor codes (TOTP) | GitHub: paste a base32 secret, Set → the code an authenticator computes, a 1–30 s countdown; "Copy two-factor code" and the collapsed row's "2FA: …" button copy it. |
| 49 | two-factor code from an otpauth:// URI | Two-factor codes (TOTP) | Notion: paste an `otpauth://totp/…` URI → the right code, in the editor and the collapsed row. |
| 50 | two-factor code from a QR image | Two-factor codes (TOTP) | Spacey: upload a QR image (`qrcode-generator`) of an `otpauth://` URI with "Scan QR image" → the right code. |
| 51 | invalid two-factor secret is refused | Two-factor codes (TOTP) | "not a secret!" → "Not a valid TOTP secret or otpauth:// URI."; an empty Set adds nothing. |
| 52 | countdown turns red before the code expires | Two-factor codes (TOTP) | GitHub's collapsed code turns red with ≤ 5 s left (waits up to 35 s). |
| 53 | two-factor secrets saved | — | Save. |
| **settings** | | | |
| 54 | focus mode is on by default | Synced settings | Settings shows Focus mode on; editing GitHub lists only GitHub; Done brings all 6 back. |
| 55 | focus mode off keeps the whole list | Synced settings | Untick it → editing lists all 6. |
| 56 | search: title and notes only setting | Synced settings, Password manager UX | "Search matches title and notes only" is off by default, and its "?" explains that off means title, username, email, URL, notes, SSO provider and labels are searched. Notion gets the note "zebra stripes". Off → "octocat" finds GitHub and "google" finds Notion (SSO); on → both find nothing, while "notion" (title) and "zebra" (notes) still find Notion; off again → "google" finds Notion. |
| 57 | password autofill suppressed by default | Synced settings | The save dialog's password input has `autocomplete="new-password"` and `data-1p-ignore`, and a show/hide eye; save. |
| 58 | settings survive a reload | Synced settings | Lock, reload, unlock → Focus mode is still off (it's in the vault); turn it back on, save. |
| 59 | password fill & save setting | Synced settings | Turn "Browser password fill & save" on → save dialog `autocomplete="current-password"`; after a reload the unlock screen follows it too; off again → back to `new-password`. |
| 60 | save needs the master password | Save protection | Edit, Save with a wrong password → "Wrong password."; the right one saves. |
| 61 | concurrent write is detected | Save protection | A second browser context (same account) saves first → this tab's save gets "The vault changed elsewhere…" (409); after lock/unlock it shows the other tab's edit. |
| **offline** | | | |
| 62 | offline unlock | Offline mode | Lock, go offline (`context.setOffline`), unlock. Cache on: "Offline — read only", no "+ Add" / Save, fields disabled. Cache off: "Unlock failed. Check your connection…", then unlock online. |
| 63 | offline recovers when the network returns | Offline mode | Cache on: back online → "Synced" and "+ Add" return by themselves. |
| 64 | offline stays read-only when the vault changed meanwhile | Offline mode | Cache on: offline unlock, a second context saves a change, back online → "The vault changed on Drive while you were offline…" and still read-only; lock/unlock loads the change. |
| **security-dialog** | | | |
| 65 | export keyfile and recovery code | Per-device keyfile | Security: all 5 password fields (change ×3, export, two-factor set-up), 6 with biometric unlock on (its enable form), have a show/hide eye; wrong password → "Wrong password." and no key is shown (the vault Worker checks the password itself); right one → "Key <kid>", the recovery code from step 2, and a download holding the same key. |
| 66 | change master password | Master-password strength | A wrong current password → "Current password is wrong." and no vault upload (checked inside the vault Worker). A weak new password ("password") shows the meter reading "Very weak" and is soft-blocked — a warning appears, the button becomes "Use weak password", and nothing is uploaded. Then change it with a strong new password → "Password changed — vault re-encrypted."; the old password is refused, the new one unlocks; change it back. |
| **two-factor** | | | |
| 67 | enable two-factor | Two-factor vault delivery | Security → password → "Set up two-factor"; read the manual key, enter the current code, Enable → "Two-factor authentication enabled.", ✕ closes. |
| 68 | unlock asks for a two-factor code | Two-factor vault delivery | Lock, reload, password + keyfile → the "Two-factor code" field (401 `totp_required`). |
| 69 | show password keeps focus and Tab goes to the code | Two-factor vault delivery, Password *and* keyfile | "Show password" reveals the password and "Hide password" masks it, focus stays in the password field both times; Tab then lands on the code field (the eye button is skipped). |
| 70 | wrong two-factor code is rejected | Two-factor vault delivery | Right password, the code from an hour ago → "Wrong password, keyfile or two-factor code…" (401 from `POST /api/vault/unlock`); the code field stays, emptied, and "Wrong password or keyfile." never shows. |
| 71 | wrong password and wrong code are rejected | Two-factor vault delivery | Wrong password + the code from an hour ago → the same generic message; the code field stays, emptied. |
| 72 | wrong password with the right code is rejected | Two-factor vault delivery | Wrong password + the current code (the server accepts it) → the same generic message (never which one was wrong); the code field stays, emptied. |
| 73 | unlock with two-factor code | Two-factor vault delivery | Right password + a fresh code, after the refused attempts → the vault opens. |
| 74 | disable two-factor | Two-factor vault delivery | Security → the password field has a show/hide eye; password, shown → "Disable 2FA" → "Two-factor authentication disabled.", and the set-up form's password field starts masked. |
| 75 | unlock without a code after disabling | Two-factor vault delivery | Lock, reload → no code field; a wrong password → "Wrong password or keyfile." and still no code field; the right one unlocks. |
| **page-security** | | | |
| 76 | strict content security policy | Strict Content-Security-Policy | The page's CSP header: `script-src` has `'self'`, a nonce and build hashes and no `'unsafe-inline'`/`'unsafe-eval'`; `object-src`, `base-uri` and `frame-ancestors` are `'none'`; `default-src`, `connect-src`, `style-src`, `font-src`, `manifest-src` are `'self'`, `style-src-attr` is `'unsafe-inline'`, `img-src` is `'self' data: blob:`, `worker-src` is `'self' blob:` and `form-action` is `'self' https://accounts.google.com`. (Every step fails on a CSP violation, so the whole run exercises this policy.) |
| 77 | security response headers | Strict Content-Security-Policy | The page has `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and a `Permissions-Policy` with `camera=()`, `microphone=()`, `geolocation=()` and `clipboard-write`, `publickey-credentials-get`/`-create` limited to `(self)`; `Strict-Transport-Security` is sent over https only (absent over the demo server's http); `/api/vault` and a `/_next/static` chunk also have nosniff. |
| 78 | injected script is blocked and flagged | Strict CSP, Script tamper-evidence | The self-check status is `ok`; append an inline `<script>` → CSP blocks it (it never runs), "Unexpected page modification detected" appears and the status turns `unexpected`; Dismiss hides it (same banner for script and native-API findings). |
| 79 | native-API tamper: tier-1 warns, tier-2 stays quiet | Script tamper-evidence | In a throwaway context, wrapping `Worker.prototype.postMessage` (tier 1 — the vault Worker channel a malicious extension hooks) before load raises the "Unexpected page modification detected" banner, naming the builtin and advising a separate extension-free browser profile; wrapping `fetch` (tier 2 — also patched by benign extensions) raises no banner (console-only). |
| 80 | zero-knowledge: nothing readable reaches the server | Zero-knowledge server | Across every request of the run (page and Worker, ≥ 10 vault uploads), no URL or body contains the master passwords, entry names, usernames, notes, entry passwords or TOTP seeds; an upload is an encrypted envelope (`ciphertext`, `nonce`). |
| 81 | oversized vault upload refused | — | `PUT /api/vault` with a body over the cap (10 MiB + 64 KiB) → `413 {"error":"payload_too_large"}`, and `GET /api/vault` still answers 200 (the vault is untouched). |
| **biometric** | | | |
| 82 | biometric unlock hidden when turned off | Biometric unlock | Only without `PORTUNUS_BIOMETRIC_UNLOCK=1` (a no-op otherwise). With a virtual authenticator (CDP WebAuthn, PRF) attached and a record + "Not now" answer planted in `localStorage`, lock/reload/unlock → both are purged, no set-up offer, no "Biometric unlock" section in Security, no "Unlock with biometrics" button. |
| 83 | biometric unlock needs an authenticator with PRF | Biometric unlock | Steps 81–91 only with `PORTUNUS_BIOMETRIC_UNLOCK=1` (no-ops otherwise). No authenticator → no set-up offer; an authenticator without PRF → enabling says "This authenticator can't do biometric unlock (it lacks the PRF extension)." and stores nothing. |
| 84 | one-time biometric set-up offer | Biometric unlock | PRF authenticator attached, password unlock → "Unlock with biometrics next time?"; "Not now" hides it and stores `localStorage["portunus.device-unlock-dismissed.<kid>"]`, so it stays hidden after the next unlock; with that cleared it's back, and "Set up" opens Security on the Biometric unlock section. |
| 85 | enable biometric unlock | Biometric unlock | A wrong master password → "Wrong password.", nothing stored; the right one → "On for this device since …", `localStorage["portunus.device-unlock.<kid>"]` holds the record (version 2, not the master password), the offer is gone. |
| 86 | unlock with biometrics | Biometric unlock | Lock (no reload) → "Unlock with biometrics" leads, nothing starts by itself (still locked 1 s later), the password field doesn't take focus; click → the vault opens with no password. |
| 87 | biometric unlock starts when the page loads | Biometric unlock | Reload → the check runs without a tap and the vault opens. |
| 88 | failed biometric check falls back to the password | Biometric unlock | `isUserVerified` off, reload → the automatic check fails quietly (no error, the button stays); click → "Biometric unlock didn't work. Try again or use your master password.", the record is kept; the password still unlocks. The virtual authenticator can't be switched back, so a fresh one is attached and biometric unlock is removed and enabled again. |
| 89 | save confirmed with biometrics | Biometric unlock, Save protection | Add an entry, Save. Save confirmation on: "Confirm with biometrics" saves it. With `PORTUNUS_BIOMETRIC_SAVE_CONFIRM=0`: no such button, the password saves it. |
| 90 | biometric unlock with two-factor | Biometric unlock, Two-factor vault delivery | Enable two-factor (password, confirm a code); reload → the code field shows, nothing starts by itself (still locked 1 s later) and "Unlock with biometrics" is disabled; with `isUserVerified` off, enter a code and click it → "Biometric unlock didn't work…", the code is still in the field and unlocks with the password (the check runs before the vault fetch, so no code was spent); with a fresh authenticator and biometric unlock enabled again, reload, a fresh code, click → the vault opens with no password; disable two-factor again. |
| 91 | password change turns biometric unlock off | Biometric unlock | Change the master password in Security → "The password change turned biometric unlock off…" and the record is gone; change it back; enable again and point the record's `headerDigest` at another vault header (another device's record from before the change), reload → the automatic check says "Biometric unlock needs to be set up again…", drops the record and the button; unlock with the password. |
| 92 | an old (v1) biometric record must be set up again | Biometric unlock, Per-device keyfile | Enable again, rewrite the stored record as `version: 1` (wrapped without the keyfile); reload → "Biometric unlock needs to be set up again…", the record is gone and "Unlock with biometrics" isn't offered; unlock with the password. |
| 93 | remove biometric unlock | Biometric unlock, Per-device keyfile | Enable, Security → "Remove biometric unlock" → record gone, the Enable form is back; enable, lock (no reload, which would unlock), the unlock screen's "Remove biometric unlock" → button and record gone; enable, menu → Remove key → record gone too; unlock with the keyfile file (installs it again). |
| **session** | | | |
| 94 | account shown in the menu | — | The menu shows `demo@portunus.local`. |
| 95 | Save shown only when unsaved, Lock beside it | Auto-lock, Save protection | The menu has no "Lock" item; with nothing unsaved there is no Save button but the lock-icon "Lock" button is there; an unsaved edit brings Save back with Lock right after it, filled in the same primary color with the same on-primary icon/text color. Declining "lock anyway?" (asked exactly once) keeps the vault open ("Unsaved changes" status); saving hides Save, focus moves to Lock and the status reads "Synced"; another edit, accepting the confirm locks; unlock again. |
| 96 | themes, remembered per browser | Themes | Light and Dark (Material 3 schemes) set `<html data-theme>`, give the page different surface colors, and set the browser-chrome colour (the first matching `<meta name="theme-color">`) to that scheme, even with the OS emulated the other way and after a reload; they are stored in `localStorage["portunus-theme"]`. Back to System: no `data-theme`, and page and chrome colour follow an emulated OS dark / light preference; a stored `original` (the retired theme) falls back to System after a reload. |
| 97 | auto-lock countdown, paused while unsaved | Auto-lock | With Playwright's fake clock and the idle time `PORTUNUS_AUTO_LOCK_SECONDS` (default 5:00): the countdown starts within 10 s of it; a minute before the end it shows 0:50–1:00; moving the mouse resets it; an unsaved edit shows "auto-lock paused" and a minute past the idle time the vault is still open. |
| 98 | auto-lock locks when idle | Auto-lock | Save, search for a term that matches nothing ("No entries match your search."), idle time + 1 s → "Unlock vault". |
| 99 | timer lock keeps the search filter; Lock and a reload drop it | Auto-lock | Unlock → the search box still holds the term and the list shows "No entries match your search." straight away; no localStorage or sessionStorage value holds the term. Lock button, unlock → the search box is empty. Search again, idle time + 1 s → locked; reload, unlock → the search box is empty. Lock. |
| 100 | hidden page: blurred lock cover, gone on return | Hidden-page lock | Unlock; no cover and the vault isn't `inert` while visible. Focus in the search box, page faked hidden (`visibilityState` + `visibilitychange`) → the cover (`[data-hidden-cover]`) is up with a "Hidden while you're away" status, `main` and the footer have a 20–29 px `filter: blur` and the vault is `inert`; 1 s before the grace period ends it's still unlocked; visible again → the cover is gone, the vault is no longer `inert` or blurred and still open, and focus is back in the search box. |
| 101 | focus loss: covered while away, clears on focus, locks after the grace period | Hidden-page lock | The page stays visible but the window loses focus (`document.hasFocus()` faked false + a window `blur`) → cover up, vault `inert`; 1 s before the grace period ends still unlocked; focus back → cover gone, not `inert`, still open. Focus lost again and the grace period + 1 s passes → "Unlock vault" while still unfocused; unlock. |
| 102 | focus loss: can be turned off in Settings; a hidden page still covers | Hidden-page lock, Synced settings | "Blur when the window loses focus" is on by default; turned off → the window loses focus 5 s past the grace period: no cover, still unlocked; a hidden page still covers (and clears on return). Turned back on and saved. |
| 103 | hidden page: unsaved changes keep it unlocked | Hidden-page lock | An unsaved edit, hidden 5 s past the grace period → still unlocked, cover still up; visible → cover gone; save. |
| 104 | hidden page: an open file picker keeps it unlocked | Hidden-page lock | "Scan QR image" opens the file chooser (intercepted); hidden 5 s past the grace period, then an image with no QR code is chosen while still hidden and 10 s more pass → still unlocked; visible → cover gone, "No QR code found in that image." |
| 105 | hidden page: locks on return once the grace period passed | Hidden-page lock | Hidden, then the clock is moved 5 s past the grace period without running timers (a frozen mobile page); visible → "Unlock vault", no cover left. Then the vault is unlocked while the page is hidden (the user left during key derivation) → it opens covered and `inert`; visible → cover gone. |
| 106 | hidden page: locks while hidden after the grace period | Hidden-page lock | Hidden; 1 s before the grace period ends still unlocked; 2 s later → "Unlock vault" while still hidden. |
| 107 | sign out | — | "Sign out" on the unlock screen → "Sign in with Google". |

The vault's own two-factor secret (step 67) is the one secret the server
receives on purpose, since the server checks the codes. Step 76 therefore
doesn't check it.

The server accepts each time-step's code only once (replay protection), so
steps 67, 72, 73 and 89 each wait for a fresh 30-second window, if needed, before
entering a code. With the 30 s idle step and the red-countdown wait, a run
takes about 1½–2 minutes.

Checked across every step:

- No uncaught page errors.
- No `console.error` output. The browser's generic "Failed to load resource"
  message is skipped, because HTTP errors are checked below with their URL.
  A step can allow specific messages in its `allowConsole` list. Only step 78
  does, for the CSP violation it causes on purpose.
- No CSP violations (`securitypolicyviolation`). This catches a production
  build whose inline-script hashes don't match.
- No HTTP response ≥ 400, except the ones a step declares in its
  `allowHttp` list: `GET /api/vault` → 404 on first sign-in (no vault yet),
  `PUT /api/vault` → 409 for the refused creates (steps 10–11) and the
  concurrent write (step 61), `PUT /api/vault` → 413 for the oversized
  upload (step 80), `GET /api/vault` → 404 while step 11 forces the
  create screen, `GET /api/vault` → 401 while two-factor is on (steps 68 and 89), and
  `POST /api/vault/unlock` → 401 for the wrong codes (steps 70–71).
- No request leaves the server under test. Every browser context (including
  the second tabs of steps 61 and 64) aborts and reports any request to
  another origin, except the stubbed Pwned Passwords API. A new outside call
  fails the run rather than quietly needing the internet. Installing
  dependencies and building the image still need the network; the run
  itself doesn't.

### Not covered

- **Google Drive storage** (the `Portunus Application` folder, `drive.file`
  scope), **real Google OAuth** and **tamper-detected vault files**. Demo
  mode stubs sign-in, keeps the vault in memory and turns signing off
  (`isSigningEnabled()` in `src/lib/signing.ts`). These need a manual check
  against a real deployment. Signatures (including the binding to the Drive
  file id, the legacy formats and the one-write create) are unit-tested in
  `src/lib/signing.test.ts` and `src/app/api/vault/route.signing.test.ts`.
- HSTS over HTTPS: the demo server runs over http; the https side is
  unit-tested in `src/lib/security-headers.test.ts`.
- **Single Docker image**: covered by `npm run full-smoke` itself, which
  builds the image and runs these tests against it, but not by `npm run smoke`.
  That includes the `*_FILE` entrypoint: `deploy:local` (and so `full-smoke`)
  turns demo mode on with `PORTUNUS_DEMO_MODE_FILE`, a secret file (CRLF
  ending) copied into the container, so a broken entrypoint fails the
  readiness check. Its error cases are unit-tested in
  `docker-entrypoint.test.ts`.
- Two-factor when saving after the grant has expired (the save dialog's code
  field), and the lockout after 5 wrong codes.
- Re-masking when the tab is hidden: headless Chromium doesn't change
  `document.visibilityState`.
- Biometric unlock on a real phone sensor or security key. The runs use
  Chromium's virtual authenticator; the flows are unit-tested in
  `src/lib/biometric/`. Demo mode stores unsigned vaults, so biometric
  unlock on a **signed** vault (records stay valid across re-signed saves
  and two-factor on/off) is tested against the real route in
  `src/app/api/vault/route.biometric.test.ts`.
- **Argon2id KDF cost** (`PORTUNUS_KDF_TIME` / `PORTUNUS_KDF_MEM_MIB`) and the
  opportunistic cost upgrade on save. The cost lives in the envelope header,
  not the UI, so there is nothing for the demo browser to assert. The target
  parsing, the monotonic (per-dimension) upgrade decision and the
  re-wrap-on-save path are unit-tested in `src/lib/kdf-env.test.ts`,
  `src/crypto/kdf-upgrade.test.ts` and `src/lib/vault-session.kdf-upgrade.test.ts`.
  That last file also asserts the accepted consequence that a cost upgrade
  changes the header digest, which invalidates biometric device-unlock records
  (they re-enroll on next unlock) — see the README note on biometric
  re-enrollment.

## Setup (once)

```bash
npx playwright install --with-deps chromium
```

`--with-deps` installs Chromium's system libraries and needs sudo. Docker is
needed for `full-smoke` and `deploy:local`.

If Playwright refuses with "does not support chromium on <distro>" (a distro
newer than the installed Playwright release, e.g. Ubuntu 26.04), install the
build for the previous Ubuntu LTS and the libraries by hand:

```bash
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright install chromium
sudo apt-get install -y libnss3 libnspr4 libasound2t64
```

## Running

| Command | What it does |
|---|---|
| `npm run full-smoke` | Builds the production image, runs it in a throwaway container (`portunus-smoke`, port 3002), runs the tests, and always removes the container. Use this before opening a PR. |
| `npm run full-smoke-with-screenshots` | Same as `full-smoke`, plus a screenshot after every step in `./smoke-artifacts/steps/` (see `SMOKE_SCREENSHOTS` below). |
| `npm run smoke` | Runs the tests against a server that is already running (default `http://localhost:3001`). |
| `npm run deploy:local` | Builds the production image and runs it in demo mode as `portunus-local` on `http://localhost:3001`, ready for `npm run smoke` or manual testing. |
| `npm run deploy:local:stop` | Removes the `portunus-local` container. |

`full-smoke` and `deploy:local` test the real production build: the
standalone server and the strict-CSP script hashes, which `next dev` doesn't
exercise. For quick iteration against the dev server:

```bash
PORTUNUS_DEMO_MODE=1 npm run dev
BASE_URL=http://localhost:3000 npm run smoke
```

Each run uses a fresh browser context and therefore a fresh demo vault, so
the server never needs a restart between runs.

### In CI

The `smoke` job in `.github/workflows/node.js.yml` runs `npm run full-smoke`
on every push to main and every PR, on `ubuntu-24.04` (Playwright 1.56 can't
install its system libraries on 26.04, today's `ubuntu-latest`), three times in parallel: offline cache on
with `PORTUNUS_BIOMETRIC_UNLOCK=1`; `DISABLE_OFFLINE_MODE=1` with
`PORTUNUS_BIOMETRIC_UNLOCK=1` and `PORTUNUS_BIOMETRIC_SAVE_CONFIRM=0`; and
biometric unlock off. It needs no secrets (demo
mode). If `npx playwright install --with-deps` can't reach Ubuntu's apt
mirrors within 6 minutes, the job warns and installs Chromium without the
system packages (the runner image already has what Chromium needs). When a run fails, the job prints the container's server log and
uploads the failure screenshot and HTML as the `smoke-failure-cache-on` /
`-cache-off` / `-biometric-off` artifact (via `SMOKE_ARTIFACTS_DIR`).

Each job also writes a results table to the run's summary page: every step
with ✅/❌ and its duration.

**Screenshots of every step:** put `[smoke-screenshots]` anywhere in the
commit message (for a PR, the message of its newest commit). The job then
sets `SMOKE_SCREENSHOTS=1` and uploads the whole run, pass or fail, as the
`smoke-screenshots-cache-on` / `-cache-off` / `-biometric-off` artifact. The summary table then
names each step's screenshot. A commit without the tag runs as usual.
GitHub can't show images inside a step's log, so the screenshots are in
the artifact (a zip on the run's page), not inline.

```bash
git commit -m "Tweak the unlock form [smoke-screenshots]"
git commit --allow-empty -m "Smoke screenshots [smoke-screenshots]"  # just to get them
```

## Options

Environment variables. They work with both `smoke` and `full-smoke` unless
noted.

| Variable | Effect |
|---|---|
| `HEADED=1` | Show the browser window while the tests run. Each action is slowed to 300 ms so you can follow it. On WSL the window opens on the Windows desktop (WSLg). With `full-smoke` it appears only after the Docker build finishes. |
| `SLOWMO=<ms>` | Delay per browser action, e.g. `SLOWMO=1000`. Defaults to 300 when headed, 0 otherwise. |
| `KEEP_OPEN=1` | Implies `HEADED=1`. After the run, pass or fail, the browser stays open on the vault the test created until you press Enter in the terminal, so you can click around. With `full-smoke` the container is removed only after that. Ignored when stdin isn't a terminal. |
| `BASE_URL=<url>` | `smoke` only: the server to test (default `http://localhost:3001`). |
| `SMOKE_PORT=<port>` | `full-smoke` only: host port for the throwaway container (default 3002). |
| `DISABLE_OFFLINE_MODE=1` | Run the offline-cache steps expecting the cache off. `full-smoke` and `deploy:local` pass it on to the container; with `smoke`, start the server with the same value, since the tests can't read the server's env. Without it they expect the cache on. |
| `PORTUNUS_BIOMETRIC_UNLOCK=1` | Run the biometric-unlock steps (81–91) instead of the "turned off" one (80). Passed on to the container like `DISABLE_OFFLINE_MODE`; with `smoke`, start the server with the same value. |
| `PORTUNUS_BIOMETRIC_SAVE_CONFIRM=0` | With `PORTUNUS_BIOMETRIC_UNLOCK=1`: step 88 expects saves to need the password. Passed on and matched like the others. |
| `PORTUNUS_AUTO_LOCK_SECONDS=<s>` | The idle time steps 96–97 expect (default 300; they need at least 70, and more than `PORTUNUS_HIDDEN_LOCK_SECONDS` + 10). Passed on and matched like the others; the fake clock keeps the run fast. |
| `PORTUNUS_HIDDEN_LOCK_SECONDS=<s>` | The grace period steps 98–104 expect (default 30; they need at least 2). Passed on to the container like `DISABLE_OFFLINE_MODE`; with `smoke`, start the server with the same value. The steps fake the clock, so a long grace period doesn't slow the run. |
| `SMOKE_SCREENSHOTS=1` | Save a full-page screenshot after every step, pass or fail, as `steps/NN-step-name.png` (numbered like the table above; a failing step is `NN-…-failed.png`) under `SMOKE_ARTIFACTS_DIR`, default `./smoke-artifacts`. Kept after a passing run. `npm run full-smoke-with-screenshots` sets it for you. In CI, turned on per commit (see [In CI](#in-ci)). |
| `SMOKE_ARTIFACTS_DIR=<dir>` | Save the failure screenshot and HTML there instead of the run's temp dir (created if missing). CI uses `smoke-artifacts`, which is gitignored. |
| `DOCKER=<binary>` | `full-smoke` and `deploy:local`: Docker binary, e.g. `docker.exe` in WSL without Docker Desktop integration. |

```bash
HEADED=1 npm run full-smoke                # watch it
DISABLE_OFFLINE_MODE=1 npm run full-smoke  # the offline cache switched off
PORTUNUS_BIOMETRIC_UNLOCK=1 npm run full-smoke  # biometric unlock on
KEEP_OPEN=1 SLOWMO=800 npm run full-smoke  # watch slowly, then explore
```

## Layout

```
scripts/
├── deploy-local.mjs      # npm run deploy:local / deploy:local:stop (also used by full-smoke)
└── smoke/
    ├── tests.mjs         # the run order: concatenates the modules below
    ├── tests/            # the tests, one module per README feature group
    │   ├── core.mjs            # sign in, create, save, unlock, offline cache, exclusive create
    │   ├── keyfile.mjs         # password + keyfile, recovery code, install / remove key
    │   ├── entries.mjs         # editor fields, icons, SSO, spaces, duplicates, search, labels, sort, copy
    │   ├── secrets.mjs         # masking, re-masking, the vault Worker
    │   ├── history.mjs         # password history and entry metadata
    │   ├── hibp.mjs            # Have I Been Pwned (stubbed)
    │   ├── entry-totp.mjs      # per-entry TOTP codes
    │   ├── settings.mjs        # synced settings, save protection
    │   ├── offline.mjs         # offline mode
    │   ├── security-dialog.mjs # keyfile export, master-password change
    │   ├── two-factor.mjs      # two-factor vault delivery
    │   ├── page-security.mjs   # CSP, script tamper-evidence, zero-knowledge
    │   ├── biometric.mjs       # biometric unlock (virtual WebAuthn authenticator), on or off
    │   └── session.mjs         # lock button, themes, auto-lock, hidden-page lock, sign out (fakes the clock: keep last)
    ├── helpers.mjs       # shared constants and UI moves
    ├── network.mjs       # Pwned Passwords stub + request log
    ├── run-tests.mjs     # runner: browser, error collection, failure artifacts, options
    ├── totp.mjs          # authenticator-style TOTP codes for the two-factor tests
    ├── smoke.mjs         # harness: test a server that's already running
    └── full-smoke.mjs    # harness: build + throwaway container + test + cleanup
```

The harnesses only provide a server; everything that touches the browser is
in `run-tests.mjs`, and the checks themselves are in `tests/`.

## Adding a test

Each module in `tests/` exports an ordered list of `{ name, run(ctx) }`
steps, and `tests.mjs` concatenates them. They run one after another on the
same page and build on each other, and the first failure stops the run.
`ctx` has:

- `page`: the Playwright page,
- `baseUrl`: the server under test,
- `workDir`: a temp directory for downloads, deleted after a passing run,
- `state`: a scratch object for handing data to later steps (e.g. the
  keyfile path, the recovery code, or `state.secrets`, the plaintext the
  zero-knowledge step checks no request contains),
- `offlineCache`: false when the server runs with `DISABLE_OFFLINE_MODE`,
- `biometricUnlock` / `biometricSaveConfirm`: the server's
  `PORTUNUS_BIOMETRIC_UNLOCK` / `PORTUNUS_BIOMETRIC_SAVE_CONFIRM` flags,
- `autoLockSeconds` / `hiddenLockSeconds`: the server's
  `PORTUNUS_AUTO_LOCK_SECONDS` / `PORTUNUS_HIDDEN_LOCK_SECONDS` (300 / 30
  when unset).

Add a step to the module for its feature (or a new module, listed in
`tests.mjs`), where the state it needs exists. A new user-facing feature in
the README needs a step here too. The runner prints each step's name and
fails the step if the browser reported an error during it. Leave the page
unlocked with no entry open and nothing unsaved, as the next step expects.

If a step expects an HTTP error (e.g. a deliberately wrong code), list it
on the step as `allowHttp: [{ status, method, path }]`; an expected console
error goes in `allowConsole: [/regexp/]`. They're allowed during that step
only.

Helpers in `helpers.mjs`:

- `field()` / `notesField()`: entry-editor labels aren't `for`-associated,
  so select inputs by label text with these.
- `addEntry()`, `openEntry()`, `closeEntry()`, `entryRow()`, `entryNames()`,
  `setEntryPassword()`, `revealPassword()`: entries.
- `save()`, `lock()`, `lockAndReload()`, `fillUnlock()`, `unlock()`,
  `menu()`, `openSecurity()` / `closeSecurity()`: the common moves.
- `openSecondTab()`: a second browser context on the same account and vault
  (for conflicts and changes made elsewhere).
- `freshTotpCode(secret, state)` (from `totp.mjs`): the current two-factor
  code. It waits for a new time-step when needed, so the server's replay
  protection doesn't reject it.

`scripts/record-demo.mjs` drives the same UI, so a UI change that breaks a
selector usually needs fixing in both.

## Troubleshooting

- **"Expected a demo-mode server … ECONNREFUSED"**: nothing is listening at
  `BASE_URL`. Start `npm run deploy:local` or the dev server first, or use
  `full-smoke`.
- **Expected 404/401s**: `GET /api/vault` returns 404 on first sign-in (no
  vault yet) and 401 while two-factor is on. The steps that trigger them
  allow them via `allowHttp`. Anywhere else they fail the run.
- **"Wrong password, keyfile or two-factor code" where a valid code was expected**: the clocks
  of the test machine and the server (the Docker VM) disagree by more than
  30 s. Check `date` against `docker exec portunus-local date`.
- **No window with `HEADED=1`**: check `echo $DISPLAY` prints something
  (`:0` under WSLg); if it's empty, `export DISPLAY=:0`.
- **Container won't start**: `deploy-local.mjs` prints the container logs
  when the server isn't ready within 90 s; otherwise run
  `docker logs portunus-local`.
