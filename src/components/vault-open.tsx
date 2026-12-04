"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  BIOMETRIC_CONFIRM_SAVE_LABEL,
  BIOMETRIC_OFFER_DISMISS,
  BIOMETRIC_OFFER_ENABLE,
  BIOMETRIC_OFFER_TEXT,
  BIOMETRIC_SAVE_FAILED_MESSAGE,
  BIOMETRIC_SAVE_NEEDS_PASSWORD,
  BIOMETRIC_WAITING_LABEL,
  LOCK_BUTTON_LABEL,
  LOCK_UNSAVED_CONFIRM,
  SETTING_BLUR_ON_FOCUS_LOSS_INFO,
  SETTING_BLUR_ON_FOCUS_LOSS_LABEL,
  SETTING_SEARCH_TITLE_NOTES_ONLY_INFO,
  SETTING_SEARCH_TITLE_NOTES_ONLY_LABEL,
  WRONG_PASSWORD_MESSAGE,
} from "@/constants";
import {
  DeviceUnlockError,
  PasswordRequiredError,
  VaultUnlockError,
} from "@/crypto/errors";
import { uninstallKeyfile } from "@/crypto/keyfile";
import {
  PASSWORD_AUTOFILL_OFF,
  writePasswordFillSave,
} from "@/lib/autofill";
import { BiometricError } from "@/lib/biometric/biometric-error";
import { logBiometricFailure } from "@/lib/biometric/log-biometric-failure";
import type { BiometricInterface } from "@/lib/biometric/biometric-interface";
import {
  confirmWithThisDevice,
  removeThisDevice,
} from "@/lib/biometric/device-unlock-flow";
import {
  dismissDeviceUnlock,
  isDeviceUnlockDismissed,
} from "@/lib/biometric/device-unlock-store";
import { confirmWithoutLock } from "@/lib/hidden-lock";
import type { ListFilter, LockReason } from "@/lib/list-filter";
import { formatLockCountdown } from "@/lib/lock-countdown";
import { normalizeTotpCode } from "@/lib/totp";
import type { VaultClient } from "@/lib/vault-client";
import { applyPwnedCheck } from "@/lib/vault-doc";
import type { PublicVaultData } from "@/lib/vault-public";
import {
  fetchRemoteVault,
  isTotpRequired,
  totpErrorMessage,
  unlockTotp,
  VaultRemoteError,
} from "@/lib/vault-remote";
import { VaultEditor } from "./vault-editor";
import { HiddenCover, useHiddenLock } from "./hidden-cover";
import { VaultSecurity } from "./vault-security";
import { signOutAndClearGrant } from "./auth-buttons";
import { RevealablePasswordInput } from "@/components/secret-input";
import { useBiometricSupport, useDeviceRecord } from "@/components/use-biometric";

// Auto-lock after idle, unless unsaved changes exist — losing work would be
// worse than staying unlocked a little longer.
function useAutoLock(
  idleSeconds: number,
  dirty: boolean,
  onLock: () => void,
): number | null {
  const [secondsLeft, setSecondsLeft] = useState(idleSeconds);
  const lastActivity = useRef(0);

  useEffect(() => {
    lastActivity.current = Date.now();
    const bump = () => {
      lastActivity.current = Date.now();
    };
    const events = [
      "pointerdown",
      "pointermove",
      "keydown",
      "wheel",
      "touchstart",
    ] as const;
    for (const e of events) {
      window.addEventListener(e, bump, { passive: true });
    }
    const t = setInterval(() => {
      const elapsed = Math.floor(
        (Date.now() - lastActivity.current) / 1000,
      );
      setSecondsLeft(Math.max(0, idleSeconds - elapsed));
      if (elapsed >= idleSeconds && !dirty) onLock();
    }, 1000);
    return () => {
      for (const e of events) window.removeEventListener(e, bump);
      clearInterval(t);
    };
  }, [idleSeconds, dirty, onLock]);

  return dirty ? null : secondsLeft;
}

// Its own component so the per-second countdown re-renders only this pill,
// not VaultOpen and the whole entry list under it.
function AutoLockPill({
  idleSeconds,
  dirty,
  onLock,
}: {
  idleSeconds: number;
  dirty: boolean;
  onLock: () => void;
}) {
  const secondsLeft = useAutoLock(idleSeconds, dirty, onLock);
  return (
    <span
      className={`inline-flex h-8 items-center rounded-lg border px-3 font-mono text-xs ${
        secondsLeft === null
          ? "portunus-shine border-warning/45 text-warning"
          : "border-outline-variant text-on-surface-variant"
      }`}
    >
      {secondsLeft === null ? "auto-lock paused" : `locks in ${formatLockCountdown(secondsLeft)}`}
    </span>
  );
}

export function VaultOpen({
  session,
  initialData,
  email,
  offline,
  hibpOnEdit,
  keyfileKid,
  keyfileInstalled,
  biometric,
  biometricSaveConfirm,
  autoLockSeconds,
  hiddenLockSeconds,
  initialFilter,
  onFilterChange,
  onRemoveKeyfile,
  onLock,
}: {
  session: VaultClient;
  // Redacted document from unlock; secrets stay in the vault Worker.
  initialData: PublicVaultData;
  email: string | null;
  offline: boolean;
  // PORTUNUS_HIBP_ON_EDIT env flag: gates the silent on-edit check and
  // the HIBP row inside Settings (hidden entirely when off).
  hibpOnEdit: boolean;
  // Keyfile id — scopes the localStorage fill/save mirror to this vault.
  keyfileKid: string | null;
  keyfileInstalled: boolean;
  // NOP provider when biometric unlock is off (PORTUNUS_BIOMETRIC_UNLOCK).
  biometric: BiometricInterface;
  // PORTUNUS_BIOMETRIC_SAVE_CONFIRM: biometrics may confirm a save.
  biometricSaveConfirm: boolean;
  // PORTUNUS_AUTO_LOCK_SECONDS: idle time before the vault locks.
  autoLockSeconds: number;
  // PORTUNUS_HIDDEN_LOCK_SECONDS: how long the page may stay hidden
  // (blurred) before the vault locks.
  hiddenLockSeconds: number;
  // The list filter from before a timer lock, and where filter changes go.
  initialFilter: ListFilter | null;
  onFilterChange: (filter: ListFilter) => void;
  onRemoveKeyfile: () => void;
  onLock: (reason: LockReason) => void;
}) {
  const onTimerLock = useCallback(() => onLock("timer"), [onLock]);
  const biometricSupport = useBiometricSupport(biometric);
  const biometricKid = keyfileInstalled ? keyfileKid : null;
  const [deviceRecord, refreshDeviceRecord] = useDeviceRecord(biometricKid);
  // The one-time "set up biometric unlock?" offer after a password unlock.
  const [offerDismissed, setOfferDismissed] = useState(
    () => biometricKid === null || isDeviceUnlockDismissed(biometricKid),
  );
  const [version, setVersion] = useState(0); // bumped when session contents change
  // `draft` is what the editor shows; `saved` is the snapshot from the last
  // successful load/save. Both are redacted (no secrets — the Worker holds
  // those). Password metadata is derived at save time only, in the Worker.
  const [draft, setDraft] = useState<PublicVaultData>(initialData);
  const [saved, setSaved] = useState<PublicVaultData>(initialData);
  // The audit commits per password as results arrive; the ref lets that
  // loop always see the newest draft, including edits made mid-audit.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInfo, setSettingsInfo] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // Save unmounts once the vault is clean, so a successful save moves
  // focus here instead of letting it fall back to <body>.
  const lockRef = useRef<HTMLButtonElement>(null);
  const [savePassword, setSavePassword] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveBiometricBusy, setSaveBiometricBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The two-factor grant expired mid-session: ask for a code in the save
  // dialog instead of forcing a lock (which would drop unsaved edits).
  const [saveTotpNeeded, setSaveTotpNeeded] = useState(false);
  const [saveTotpCode, setSaveTotpCode] = useState("");
  const [isOffline, setIsOffline] = useState(offline);
  // Have I Been Pwned audit modal state. `done`/`pwned`/`failed` count
  // unique passwords (results are applied to every entry sharing one).
  const [auditOpen, setAuditOpen] = useState(false);
  const [audit, setAudit] = useState({
    total: 0,
    done: 0,
    pwned: 0,
    failed: [] as string[],
    running: false,
  });
  const auditAbort = useRef<AbortController | null>(null);
  // Drive's copy moved on while we were offline — stay read-only until
  // the user reloads (lock + unlock) to avoid clobbering it.
  const [remoteChanged, setRemoteChanged] = useState(false);

  // Mirror "password fill & save" to localStorage (scoped to this
  // vault's keyfile id) so the unlock screen — rendered before the
  // vault is readable — honors the device's last-known preference.
  useEffect(() => {
    if (keyfileKid)
      writePasswordFillSave(keyfileKid, draft.settings.allowPasswordFillSave);
  }, [keyfileKid, draft.settings.allowPasswordFillSave]);

  // Auto-recovery: when connectivity returns, re-check Drive. Unchanged
  // remote → flips back to read-write; changed → stay read-only. The
  // "online" event doesn't fire in every reconnect case, so poll lightly
  // too — this effect only lives while we're offline.
  useEffect(() => {
    if (!isOffline) return;
    const recover = async () => {
      try {
        const remote = await fetchRemoteVault(session.cachePolicy);
        if (!remote || remote.offline) return; // still unreachable / deleted
        if (await session.call("reconnect", remote)) setRemoteChanged(true);
        else {
          session.markOnline();
          setIsOffline(false);
        }
      } catch {
        // Server error or still down — remain read-only.
      }
    };
    const onOnline = () => void recover();
    const t = setInterval(() => void recover(), 30_000);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      clearInterval(t);
    };
  }, [isOffline, session]);

  // Warn before the tab closes/reloads with unsaved changes.
  useEffect(() => {
    if (!session.dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [session.dirty]);

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current
      ?.querySelector('[role="menu"]')
      ?.scrollIntoView({ block: "nearest" });
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const hiddenCovered = useHiddenLock(
    hiddenLockSeconds,
    session.dirty,
    onTimerLock,
    draft.settings.blurOnFocusLoss,
  );

  function requestLock() {
    if (
      session.dirty &&
      !confirmWithoutLock(LOCK_UNSAVED_CONFIRM)
    ) {
      return;
    }
    onLock("manual");
  }

  function commitDraft(next: PublicVaultData) {
    draftRef.current = next;
    setDraft(next);
    session.markDirty();
  }

  // Applies one password's result to every entry currently holding it, so
  // reused passwords are checked once but marked everywhere.
  function applyAuditResult(ids: string[], result: { pwned: boolean; count: number }) {
    const checkedAt = new Date().toISOString();
    const holders = new Set(ids);
    commitDraft({
      ...draftRef.current,
      entries: draftRef.current.entries.map((e) =>
        holders.has(e.id)
          ? applyPwnedCheck(e, {
              checkedAt,
              pwned: result.pwned,
              count: result.count,
            })
          : e,
      ),
    });
  }

  function startAudit() {
    // One audit at a time — reopening the menu while one runs just
    // resurfaces its progress modal.
    if (auditAbort.current) {
      setAuditOpen(true);
      return;
    }
    const entries = draftRef.current.entries.filter((e) => e.hasPassword);
    setAudit({ total: 0, done: 0, pwned: 0, failed: [], running: true });
    setAuditOpen(true);
    const controller = new AbortController();
    auditAbort.current = controller;
    void (async () => {
      // One group per distinct password; the Worker does the grouping so
      // the passwords themselves never come back here.
      let unique: string[][];
      try {
        unique = await session.call(
          "auditGroups",
          entries.map((e) => e.id),
        );
      } catch {
        unique = [];
      }
      if (controller.signal.aborted) return;
      setAudit((s) => ({ ...s, total: unique.length }));
      let first = true;
      for (const group of unique) {
        if (controller.signal.aborted) break;
        // ~100ms between requests to stay polite; skipped before the first.
        if (!first) await new Promise((r) => setTimeout(r, 100));
        first = false;
        if (controller.signal.aborted) break;
        try {
          const checked = await session.call("checkPwnedGroup", group);
          if (controller.signal.aborted) break;
          if (!checked) throw new Error("password changed");
          const { result } = checked;
          applyAuditResult(checked.ids, result);
          setAudit((s) => ({
            ...s,
            done: s.done + 1,
            pwned: s.pwned + (result.pwned ? 1 : 0),
          }));
        } catch {
          if (controller.signal.aborted) break;
          const names = entries
            .filter((e) => group.includes(e.id))
            .map((e) => e.name || "Untitled");
          setAudit((s) => ({
            ...s,
            done: s.done + 1,
            failed: [...s.failed, ...names],
          }));
        }
      }
      // Only the audit that owns the current controller may clear it —
      // a canceled task waking up must not mark a newer audit finished
      // or drop its abort handle.
      if (auditAbort.current === controller) {
        auditAbort.current = null;
        setAudit((s) => ({ ...s, running: false }));
      }
    })();
  }

  function closeAudit() {
    auditAbort.current?.abort();
    auditAbort.current = null;
    setAuditOpen(false);
  }

  async function saveWith(
    persist: (draft: PublicVaultData) => Promise<PublicVaultData>,
  ) {
    const next = await persist(draft);
    setSaved(next);
    // Anything committed while the save was in flight (audit results,
    // silent pwned checks, edits) was NOT part of the uploaded document
    // — installing `next` raw would discard it. Entries unchanged since
    // the save started take the finalized version (fresh history
    // metadata); entries touched mid-save keep their newer version and
    // stay dirty for the next save.
    const latest = draftRef.current;
    if (latest === draft) {
      setDraft(next);
      return;
    }
    const atSave = new Map(draft.entries.map((e) => [e.id, e]));
    const finalized = new Map(next.entries.map((e) => [e.id, e]));
    const merged: PublicVaultData = {
      ...latest,
      entries: latest.entries.map((e) =>
        atSave.get(e.id) === e ? (finalized.get(e.id) ?? e) : e,
      ),
    };
    // Only declare the merge clean when settings also match — a settings
    // toggle mid-save must not be swallowed by `next` (its settings were
    // snapshotted when the save started).
    if (
      merged.settings === next.settings &&
      merged.entries.length === next.entries.length &&
      merged.entries.every((e) => finalized.get(e.id) === e)
    ) {
      setDraft(next);
      return;
    }
    commitDraft(merged);
  }

  // Settings live in the vault document: toggling one edits the draft
  // (dirty → persists on the next Save, like an entry change).
  function patchSettings(patch: Partial<PublicVaultData["settings"]>) {
    commitDraft({
      ...draftRef.current,
      settings: { ...draftRef.current.settings, ...patch },
    });
  }

  function confirmSave(e: React.FormEvent) {
    e.preventDefault();
    void runSave(() => session.call("verifyPassword", savePassword), savePassword);
  }

  // Biometrics instead of the password (PORTUNUS_BIOMETRIC_SAVE_CONFIRM).
  function confirmSaveWithBiometrics() {
    if (!deviceRecord) return;
    setSaveBiometricBusy(true);
    void runSave(async () => {
      try {
        await confirmWithThisDevice(session, deviceRecord, biometric);
      } finally {
        // A stale record was just dropped — hide the button.
        refreshDeviceRecord();
      }
    }).finally(() => setSaveBiometricBusy(false));
  }

  async function runSave(verify: () => Promise<void>, password?: string) {
    if (saveBusy) return;
    setSaveBusy(true);
    setSaveError(null);
    try {
      await verify();
      if (saveTotpNeeded) {
        await unlockTotp(saveTotpCode, false);
        setSaveTotpNeeded(false);
        setSaveTotpCode("");
      }
      await saveWith((d) => session.save(d, password));
      setSaveOpen(false);
      lockRef.current?.focus();
      setSavePassword("");
      setVersion((v) => v + 1);
    } catch (e) {
      if (e instanceof VaultUnlockError) {
        setSaveError(WRONG_PASSWORD_MESSAGE);
      } else if (e instanceof BiometricError || e instanceof DeviceUnlockError) {
        if (e instanceof BiometricError) logBiometricFailure(e);
        setSaveError(BIOMETRIC_SAVE_FAILED_MESSAGE);
      } else if (e instanceof PasswordRequiredError) {
        setSaveError(BIOMETRIC_SAVE_NEEDS_PASSWORD);
      } else if (e instanceof VaultRemoteError && e.status === 409) {
        setSaveError(
          "The vault changed elsewhere since you unlocked it. Lock and unlock again to reload.",
        );
      } else if (totpErrorMessage(e)) {
        setSaveTotpNeeded(true);
        setSaveTotpCode("");
        setSaveError(
          isTotpRequired(e)
            ? "Your two-factor session expired — enter a code to save."
            : totpErrorMessage(e),
        );
      } else {
        setSaveError("Save failed — check your connection and try again.");
      }
    } finally {
      setSaveBusy(false);
    }
  }

  return (
    <div className="w-full" inert={hiddenCovered}>
      {hiddenCovered && <HiddenCover />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[28px] bg-surface-container px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {isOffline ? (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-info/40 px-3 font-medium text-info">
              Offline — read only
            </span>
          ) : (
            <span
              role="status"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-medium ${
                session.dirty
                  ? "border-warning/40 text-warning"
                  : "border-success/40 text-success"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  session.dirty ? "bg-warning" : "bg-success"
                }`}
              />
              {session.dirty ? "Unsaved changes" : "Synced"}
            </span>
          )}
          <AutoLockPill
            idleSeconds={autoLockSeconds}
            dirty={session.dirty}
            onLock={onTimerLock}
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* Save only appears once there's something to save. */}
          {!isOffline && session.dirty && (
            <button
              type="button"
              onClick={() => {
                setSavePassword("");
                setSaveError(null);
                setSaveOpen(true);
              }}
              className="h-10 rounded-full bg-primary px-6 text-sm font-medium text-on-primary shadow-m3-1 transition hover:bg-primary/90"
            >
              Save
            </button>
          )}
          <button
            ref={lockRef}
            type="button"
            onClick={requestLock}
            aria-label={LOCK_BUTTON_LABEL}
            title={LOCK_BUTTON_LABEL}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-on-primary transition hover:bg-primary/90"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex h-10 w-10 flex-col items-center justify-center gap-1 rounded-full text-on-surface-variant transition hover:bg-on-surface/8"
            >
              <span className="h-0.5 w-4 rounded bg-current" />
              <span className="h-0.5 w-4 rounded bg-current" />
              <span className="h-0.5 w-4 rounded bg-current" />
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 z-50 mt-2 w-56 max-w-[calc(100vw-3rem)] overflow-hidden rounded-sm bg-surface-container py-2 shadow-m3-2"
              >
                <div className="px-4 py-2 text-xs text-on-surface-variant">
                  Signed in as
                  <span
                    title={email ?? undefined}
                    className="block truncate text-sm font-medium text-on-surface"
                  >
                    {email}
                  </span>
                </div>
                <div role="separator" className="my-2 border-t border-outline-variant" />
                {!isOffline && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setSecurityOpen(true);
                    }}
                    className="block w-full px-4 py-3 text-left text-sm text-on-surface transition hover:bg-on-surface/8"
                  >
                    Security
                  </button>
                )}
                {!isOffline && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      startAudit();
                    }}
                    className="block w-full px-4 py-3 text-left text-sm text-on-surface transition hover:bg-on-surface/8"
                  >
                    Have I Been Pwned
                  </button>
                )}
                {!isOffline && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setSettingsInfo(null);
                      setSettingsOpen(true);
                    }}
                    className="block w-full px-4 py-3 text-left text-sm text-on-surface transition hover:bg-on-surface/8"
                  >
                    Settings
                  </button>
                )}
                {keyfileInstalled && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      if (
                        confirmWithoutLock(
                          "Remove the keyfile installed in this browser? " +
                            "You'll need your portunus.key file to unlock here next time.",
                        )
                      ) {
                        if (keyfileKid) void removeThisDevice(keyfileKid, biometric);
                        uninstallKeyfile();
                        onRemoveKeyfile();
                      }
                    }}
                    className="block w-full px-4 py-3 text-left text-sm text-error transition hover:bg-error/8"
                  >
                    Remove key
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void signOutAndClearGrant();
                  }}
                  className="block w-full px-4 py-3 text-left text-sm text-on-surface transition hover:bg-on-surface/8"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {biometricSupport.platform &&
        biometricKid !== null &&
        !deviceRecord &&
        !offerDismissed &&
        !isOffline && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-secondary-container px-4 py-3 text-sm text-on-secondary-container"
          >
            <span className="flex-1">{BIOMETRIC_OFFER_TEXT}</span>
            <button
              type="button"
              onClick={() => setSecurityOpen(true)}
              className="rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-on-primary hover:bg-primary/90"
            >
              {BIOMETRIC_OFFER_ENABLE}
            </button>
            <button
              type="button"
              onClick={() => {
                dismissDeviceUnlock(biometricKid);
                setOfferDismissed(true);
              }}
              className="rounded-full border border-outline px-3 py-1.5 text-xs text-primary font-medium hover:bg-primary/8"
            >
              {BIOMETRIC_OFFER_DISMISS}
            </button>
          </div>
        )}

      {remoteChanged && (
        <p className="mb-4 rounded-xl bg-warning-container px-4 py-3 text-sm text-warning">
          The vault changed on Drive while you were offline — lock and
          unlock again to load the latest.
        </p>
      )}

      <VaultEditor
        vault={session}
        data={draft}
        saved={saved}
        readOnly={isOffline}
        hibpOnEdit={hibpOnEdit && draft.settings.checkPwnedOnEdit}
        allowPasswordFillSave={draft.settings.allowPasswordFillSave}
        focusEdit={draft.settings.focusEdit}
        searchTitleNotesOnly={draft.settings.searchTitleNotesOnly}
        initialFilter={initialFilter}
        onFilterChange={onFilterChange}
        onChange={commitDraft}
      />
      <span className="hidden">{version}</span>

      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 px-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Settings"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[28px] bg-surface-container-high p-6 shadow-m3-3"
          >
            <h3 className="text-2xl leading-8 text-on-surface">Settings</h3>
            {hibpOnEdit && (
              <div className="mt-4">
                <div className="flex items-start gap-3">
                  <input
                    id="set-hibp"
                    type="checkbox"
                    checked={draft.settings.checkPwnedOnEdit}
                    onChange={(e) =>
                      patchSettings({ checkPwnedOnEdit: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <label
                    htmlFor="set-hibp"
                    className="flex-1 cursor-pointer text-sm text-on-surface"
                  >
                    Have I Been Pwned on edit
                  </label>
                  <button
                    type="button"
                    aria-label="About this setting"
                    aria-expanded={settingsInfo === "hibp"}
                    onClick={() =>
                      setSettingsInfo((s) => (s === "hibp" ? null : "hibp"))
                    }
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-outline text-[10px] leading-none text-on-surface-variant hover:border-outline hover:text-on-surface"
                  >
                    ?
                  </button>
                </div>
                {settingsInfo === "hibp" && (
                  <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                    When you change an entry&apos;s password, Portunus checks it
                    against api.pwnedpasswords.com using k-anonymity — only
                    the first 5 characters of its SHA-1 hash leave this
                    device. Turn this off to stop all automatic contact with
                    that service; the manual check in the menu stays
                    available. Applies after you Save.
                  </p>
                )}
              </div>
            )}
            <div className="mt-4">
              <div className="flex items-start gap-3">
                <input
                  id="set-fill-save"
                  type="checkbox"
                  checked={draft.settings.allowPasswordFillSave}
                  onChange={(e) =>
                    patchSettings({ allowPasswordFillSave: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <label
                  htmlFor="set-fill-save"
                  className="flex-1 cursor-pointer text-sm text-on-surface"
                >
                  Browser password fill &amp; save
                </label>
                <button
                  type="button"
                  aria-label="About this setting"
                  aria-expanded={settingsInfo === "fill-save"}
                  onClick={() =>
                    setSettingsInfo((s) =>
                      s === "fill-save" ? null : "fill-save",
                    )
                  }
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-outline text-[10px] leading-none text-on-surface-variant hover:border-outline hover:text-on-surface"
                >
                  ?
                </button>
              </div>
              {settingsInfo === "fill-save" && (
                <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                  Lets your browser or OS offer to fill and save passwords in
                  Portunus fields — including the master password. Off by
                  default: those prompts are suppressed everywhere,
                  including the unlock screen on this device. Applies after
                  you Save.
                </p>
              )}
            </div>
            <div className="mt-4">
              <div className="flex items-start gap-3">
                <input
                  id="set-focus-edit"
                  type="checkbox"
                  checked={draft.settings.focusEdit}
                  onChange={(e) =>
                    patchSettings({ focusEdit: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <label
                  htmlFor="set-focus-edit"
                  className="flex-1 cursor-pointer text-sm text-on-surface"
                >
                  Focus mode
                </label>
                <button
                  type="button"
                  aria-label="About this setting"
                  aria-expanded={settingsInfo === "focus"}
                  onClick={() =>
                    setSettingsInfo((s) => (s === "focus" ? null : "focus"))
                  }
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-outline text-[10px] leading-none text-on-surface-variant hover:border-outline hover:text-on-surface"
                >
                  ?
                </button>
              </div>
              {settingsInfo === "focus" && (
                <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                  When editing or adding an entry, hide the rest of your
                  entries and show only the one you&apos;re working on until
                  you press Done or Delete.
                </p>
              )}
            </div>
            <div className="mt-4">
              <div className="flex items-start gap-3">
                <input
                  id="set-blur-focus-loss"
                  type="checkbox"
                  checked={draft.settings.blurOnFocusLoss}
                  onChange={(e) =>
                    patchSettings({ blurOnFocusLoss: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <label
                  htmlFor="set-blur-focus-loss"
                  className="flex-1 cursor-pointer text-sm text-on-surface"
                >
                  {SETTING_BLUR_ON_FOCUS_LOSS_LABEL}
                </label>
                <button
                  type="button"
                  aria-label="About this setting"
                  aria-expanded={settingsInfo === "blur-focus-loss"}
                  onClick={() =>
                    setSettingsInfo((s) =>
                      s === "blur-focus-loss" ? null : "blur-focus-loss",
                    )
                  }
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-outline text-[10px] leading-none text-on-surface-variant hover:border-outline hover:text-on-surface"
                >
                  ?
                </button>
              </div>
              {settingsInfo === "blur-focus-loss" && (
                <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                  {SETTING_BLUR_ON_FOCUS_LOSS_INFO}
                </p>
              )}
            </div>
            <div className="mt-4">
              <div className="flex items-start gap-3">
                <input
                  id="set-search-title-notes"
                  type="checkbox"
                  checked={draft.settings.searchTitleNotesOnly}
                  onChange={(e) =>
                    patchSettings({ searchTitleNotesOnly: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <label
                  htmlFor="set-search-title-notes"
                  className="flex-1 cursor-pointer text-sm text-on-surface"
                >
                  {SETTING_SEARCH_TITLE_NOTES_ONLY_LABEL}
                </label>
                <button
                  type="button"
                  aria-label="About this setting"
                  aria-expanded={settingsInfo === "search-title-notes"}
                  onClick={() =>
                    setSettingsInfo((s) =>
                      s === "search-title-notes" ? null : "search-title-notes",
                    )
                  }
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-outline text-[10px] leading-none text-on-surface-variant hover:border-outline hover:text-on-surface"
                >
                  ?
                </button>
              </div>
              {settingsInfo === "search-title-notes" && (
                <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                  {SETTING_SEARCH_TITLE_NOTES_ONLY_INFO}
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-full border border-outline px-4 py-2 text-sm text-primary font-medium hover:bg-primary/8"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {securityOpen && (
        <VaultSecurity
          session={session}
          saveWith={saveWith}
          email={email}
          allowPasswordFillSave={draft.settings.allowPasswordFillSave}
          biometric={biometric}
          biometricKid={biometricKid}
          biometricRecord={deviceRecord}
          onBiometricChanged={refreshDeviceRecord}
          onChanged={() => setVersion((v) => v + 1)}
          onClose={() => setSecurityOpen(false)}
        />
      )}

      {saveOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 px-4"
          onClick={() => !saveBusy && setSaveOpen(false)}
        >
          <form
            role="dialog"
            aria-label="Confirm master password to save"
            onSubmit={confirmSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[28px] bg-surface-container-high p-6 shadow-m3-3"
          >
            <h3 className="text-2xl leading-8 text-on-surface">
              Confirm master password to save
            </h3>
            <RevealablePasswordInput
              value={savePassword}
              onValueChange={setSavePassword}
              autoFocus
              {...(draft.settings.allowPasswordFillSave
                ? { autoComplete: "current-password" }
                : PASSWORD_AUTOFILL_OFF)}
              wrapperClassName="mt-4"
              className="w-full rounded-sm border border-outline bg-transparent px-3 py-2.5 text-on-surface outline-none focus:border-primary focus:ring-1 focus:ring-primary"
            />
            {saveTotpNeeded && (
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Two-factor code"
                value={saveTotpCode}
                onChange={(e) => setSaveTotpCode(normalizeTotpCode(e.target.value))}
                placeholder="Two-factor code"
                className="mt-3 w-full rounded-sm border border-outline bg-transparent px-3 py-2.5 font-mono tracking-widest text-on-surface outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              />
            )}
            {saveError && (
              <p className="mt-3 text-sm text-error">{saveError}</p>
            )}
            {biometricSaveConfirm && biometricSupport.supported && deviceRecord && (
              <button
                type="button"
                onClick={confirmSaveWithBiometrics}
                disabled={saveBusy || (saveTotpNeeded && !saveTotpCode.trim())}
                className="mt-4 w-full rounded-full border border-outline px-4 py-2 text-sm font-medium text-primary transition hover:bg-primary/8 disabled:border-on-surface/12 disabled:text-on-surface/38"
              >
                {saveBiometricBusy ? BIOMETRIC_WAITING_LABEL : BIOMETRIC_CONFIRM_SAVE_LABEL}
              </button>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveOpen(false)}
                disabled={saveBusy}
                className="rounded-full border border-outline px-4 py-2 text-sm text-primary font-medium hover:bg-primary/8"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  saveBusy || !savePassword || (saveTotpNeeded && !saveTotpCode.trim())
                }
                className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary disabled:bg-on-surface/12 disabled:text-on-surface/38"
              >
                {saveBusy && !saveBiometricBusy ? "Saving…" : "Save to Drive"}
              </button>
            </div>
          </form>
        </div>
      )}

      {auditOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 px-4"
          onClick={closeAudit}
        >
          <div
            role="dialog"
            aria-label="Have I Been Pwned check"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[28px] bg-surface-container-high p-6 shadow-m3-3"
          >
            <h3 className="text-2xl leading-8 text-on-surface">
              Have I Been Pwned check
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
              Passwords are hashed locally with SHA-1 and only the first 5
              hash characters are sent to api.pwnedpasswords.com — the
              password itself and its full hash never leave this device.
            </p>
            {audit.total === 0 ? (
              <p className="mt-4 text-sm text-on-surface-variant">
                No entries have passwords to check.
              </p>
            ) : (
              <>
                <div className="mt-4">
                  <div className="h-1 overflow-hidden rounded-full bg-secondary-container">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{
                        width: `${(audit.done / audit.total) * 100}%`,
                      }}
                    />
                  </div>
                  <p
                    className="mt-2 text-sm text-on-surface"
                    aria-live="polite"
                  >
                    {audit.done} / {audit.total} checked
                  </p>
                </div>
                {!audit.running && (
                  <p className="mt-3 text-sm text-on-surface">
                    {audit.pwned === 0
                      ? "No passwords found in breaches."
                      : `${audit.pwned} of ${audit.total} passwords found in breaches — entries are labelled "pwned" and highlighted.`}
                  </p>
                )}
                {audit.failed.length > 0 && (
                  <p className="mt-2 text-xs text-warning">
                    Check failed for: {audit.failed.join(", ")}
                  </p>
                )}
              </>
            )}
            <div className="mt-5 flex justify-end gap-2">
              {audit.running ? (
                <button
                  type="button"
                  onClick={closeAudit}
                  className="rounded-full border border-outline px-4 py-2 text-sm text-primary font-medium hover:bg-primary/8"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={closeAudit}
                  className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary"
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
