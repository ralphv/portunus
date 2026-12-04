"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { KdfTarget } from "@/crypto/kdf-upgrade";
import type { Keyfile } from "@/crypto/keyfile";
import { loadInstalledKeyfile } from "@/crypto/keyfile";
// Not from @/factory: that barrel also re-exports the server-side store and
// schema-validator factories, which would pull Zod (it probes Function(),
// refused by the strict CSP) and the Drive client into the browser bundle.
import { createBiometricFactory } from "@/lib/biometric/factory";
import type { BiometricConfig } from "@/lib/biometric/biometric-env";
import type { LockConfig } from "@/lib/lock-env";
import {
  EMPTY_LIST_FILTER,
  filterToRestore,
} from "@/lib/list-filter";
import type { ListFilter, LockReason } from "@/lib/list-filter";
import { purgeDeviceUnlocks } from "@/lib/biometric/device-unlock-store";
import type { UnlockedVault } from "@/lib/vault-client";
import {
  fetchRemoteVault,
  isTotpRequired,
  isVaultSignatureInvalid,
  VAULT_SIGNATURE_INVALID_MESSAGE,
  VaultRemoteError,
} from "@/lib/vault-remote";
import { SignOutButton } from "./auth-buttons";
import { VaultCreate } from "./vault-create";
import { VaultOpen } from "./vault-open";
import { VaultUnlock } from "./vault-unlock";

type Stage = "loading" | "unlock" | "create" | "open";

export function VaultApp({
  email,
  sessionError,
  hibpOnEdit,
  offlineCache,
  biometric,
  lock,
  kdf,
}: {
  email: string | null;
  sessionError: string | null;
  hibpOnEdit: boolean;
  // DISABLE_OFFLINE_MODE, resolved on the server (see vault-remote.ts).
  offlineCache: boolean;
  // PORTUNUS_BIOMETRIC_UNLOCK / PORTUNUS_BIOMETRIC_SAVE_CONFIRM, resolved on
  // the server (src/lib/biometric/biometric-env.ts).
  biometric: BiometricConfig;
  // PORTUNUS_AUTO_LOCK_SECONDS / PORTUNUS_HIDDEN_LOCK_SECONDS, resolved on
  // the server (src/lib/lock-env.ts).
  lock: LockConfig;
  // PORTUNUS_KDF_TIME / PORTUNUS_KDF_MEM_MIB target Argon2id cost, resolved
  // on the server (src/lib/kdf-env.ts). Used when creating a vault, changing
  // the password, or opportunistically re-wrapping an under-cost vault.
  kdf: KdfTarget;
}) {
  const cachePolicy = useMemo(() => ({ offlineCache }), [offlineCache]);
  const biometricProvider = useMemo(
    () => createBiometricFactory(biometric.unlock),
    [biometric.unlock],
  );
  // Turned off by the operator: records left from when it was on go too,
  // and the passkey manager is told their passkeys are gone. That needs the
  // real WebAuthn provider (the flag-off one is a NOP), hence `true`.
  useEffect(() => {
    if (biometric.unlock) return;
    const forgotten = purgeDeviceUnlocks();
    if (forgotten.length) {
      const webauthn = createBiometricFactory(true);
      for (const id of forgotten) void webauthn.forget(id);
    }
  }, [biometric.unlock]);
  const [stage, setStage] = useState<Stage>("loading");
  const [keyfile, setKeyfile] = useState<Keyfile | null>(null);
  const [keyfileInstalled, setKeyfileInstalled] = useState(false);
  const [session, setSession] = useState<UnlockedVault | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [totpRequired, setTotpRequired] = useState(false);
  // Biometric unlock starts by itself when the page loads, but not after a
  // lock: the user just chose to lock.
  const [autoBiometric, setAutoBiometric] = useState(true);
  // The entry list's filter, mirrored here while the vault is open. A timer
  // lock keeps it so the next unlock applies it again. Memory only: a reload
  // or a new browser session starts with no filter.
  const filterRef = useRef<ListFilter>(EMPTY_LIST_FILTER);
  const [restoreFilter, setRestoreFilter] = useState<ListFilter | null>(null);
  const handleFilterChange = useCallback((filter: ListFilter) => {
    filterRef.current = filter;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const installedP = loadInstalledKeyfile().catch(() => null);
      const applyKeyfile = async () => {
        const installed = await installedP;
        if (cancelled) return false;
        setKeyfile(installed);
        setKeyfileInstalled(installed !== null);
        return true;
      };
      try {
        const remote = await fetchRemoteVault(cachePolicy);
        if (!(await applyKeyfile())) return;
        setStage(remote ? "unlock" : "create");
      } catch (e) {
        if (!(await applyKeyfile())) return;
        if (isTotpRequired(e)) {
          setTotpRequired(true);
          setStage("unlock");
          return;
        }
        setError(
          isVaultSignatureInvalid(e)
            ? VAULT_SIGNATURE_INVALID_MESSAGE
            : e instanceof VaultRemoteError && e.status === 401
              ? "Session expired — sign out and sign in again."
              : "Could not reach Google Drive. Check your connection and reload.",
        );
        setStage("unlock");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cachePolicy]);

  const handleOpen = useCallback((s: UnlockedVault, kf: Keyfile) => {
    setSession(s);
    setKeyfile(kf);
    // The create/unlock flow may have just installed the keyfile; refresh the
    // flag from localStorage so the menu knows "Remove key" is available.
    loadInstalledKeyfile()
      .then((installed) => setKeyfileInstalled(installed !== null))
      .catch(() => {});
    setError(null);
    // The initial-fetch 2FA hint is stale once open: 2FA may be disabled
    // before the next lock, and the unlock screen re-learns it from the server.
    setTotpRequired(false);
    setStage("open");
  }, []);

  const handleLock = useCallback((reason: LockReason) => {
    setRestoreFilter(filterToRestore(reason, filterRef.current));
    filterRef.current = EMPTY_LIST_FILTER;
    session?.client.lock();
    // Every unlock of a two-factor vault needs a fresh code; ask up front.
    setTotpRequired(session?.client.totpEnabled ?? false);
    setAutoBiometric(false);
    setSession(null);
    setStage("unlock");
  }, [session]);

  return (
    <div className="w-full">
      {/* When unlocked, the account line and sign out live in VaultOpen's menu. */}
      {stage !== "open" && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-on-surface">
            Signed in as{" "}
            <span className="font-medium text-on-surface">{email}</span>
          </p>
          <SignOutButton />
        </div>
      )}
      {sessionError && (
        <p className="mb-4 rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          Session error: {sessionError}. Sign in again.
        </p>
      )}
      {stage === "loading" && (
        <p className="py-16 text-center text-sm text-on-surface-variant">
          Checking your vault…
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          {error}
        </p>
      )}
      {stage === "unlock" && (
        <VaultUnlock
          keyfile={keyfile}
          keyfileInstalled={keyfileInstalled}
          totpRequired={totpRequired}
          autoBiometric={autoBiometric}
          cachePolicy={cachePolicy}
          kdf={kdf}
          biometric={biometricProvider}
          onKeyfile={(kf, installed) => {
            setKeyfile(kf);
            setKeyfileInstalled(installed);
          }}
          onOpen={handleOpen}
          onNoVault={() => setStage("create")}
        />
      )}
      {stage === "create" && (
        <VaultCreate
          cachePolicy={cachePolicy}
          kdf={kdf}
          email={email}
          onOpen={handleOpen}
        />
      )}
      {stage === "open" && session && (
        <VaultOpen
          session={session.client}
          initialData={session.data}
          email={email}
          offline={session.client.offline}
          hibpOnEdit={hibpOnEdit}
          keyfileKid={keyfile?.kid ?? null}
          keyfileInstalled={keyfileInstalled}
          biometric={biometricProvider}
          biometricSaveConfirm={biometric.saveConfirm}
          autoLockSeconds={lock.autoLockSeconds}
          hiddenLockSeconds={lock.hiddenLockSeconds}
          initialFilter={restoreFilter}
          onFilterChange={handleFilterChange}
          onRemoveKeyfile={() => {
            setKeyfile(null);
            setKeyfileInstalled(false);
          }}
          onLock={handleLock}
        />
      )}
    </div>
  );
}
