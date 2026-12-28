import { useState, type FormEvent } from "react";
import { useText } from "../i18n";
import { api, ApiClientError, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";

const failedField = (error: unknown): unknown =>
  error instanceof ApiClientError && error.code === "VALIDATION_ERROR" ? error.details?.field : undefined;

/** Two new-password boxes that must match, shared by both account forms. */
function NewPassword({ label }: { label: string }) {
  const { t } = useText();
  return <>
    <label>{label} <input type="password" name="new" autoComplete="new-password" required minLength={8}
      aria-describedby="new-password-hint" /></label>
    <p className="hint" id="new-password-hint">{t.passwordHint}</p>
    <label>{t.confirmPassword} <input type="password" name="confirm" autoComplete="new-password" required /></label>
  </>;
}

export function AccountPanel() {
  const { t } = useText();
  const { isGuest, email } = useStore((state) => state.session);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const value = (name: string) => String(form.get(name) ?? "");
    setError("");
    setDone("");
    if (value("new") !== value("confirm")) {
      setError(t.passwordMismatch);
      return;
    }
    setBusy(true);
    try {
      if (isGuest) await api.upgradeGuest(value("email"), value("new"));
      else await api.changePassword(value("current"), value("new"));
      const message = isGuest ? t.accountCreated : t.passwordChanged;
      setDone(message);
      useStore.getState().notify(message, "success");
      element.reset();
    } catch (failure) {
      const field = failedField(failure);
      setError(field === "email" ? t.registerFailed
        : field === "current_password" ? t.wrongPassword : describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <p>{isGuest ? t.guestAccount : <>{t.signedInAs} <strong className="email">{email}</strong></>}</p>
    <section className="setting">
      <h3>{isGuest ? t.register : t.changePassword}</h3>
      {isGuest && <p className="hint">{t.upgradeHint}</p>}
      {done && <p className="notice" role="status">{done}</p>}
      <form key={String(isGuest)} onSubmit={(event) => void submit(event)}>
        {isGuest
          ? <label>{t.email} <input type="email" name="email" autoComplete="email" required /></label>
          : <>
            <input className="sr-only" type="email" autoComplete="username" value={email ?? ""} readOnly tabIndex={-1} aria-hidden="true" />
            <label>{t.currentPassword} <input type="password" name="current" autoComplete="current-password" required /></label>
          </>}
        <NewPassword label={isGuest ? t.password : t.newPassword} />
        {error && <p className="alert" role="alert">{error}</p>}
        <button className="primary wide" disabled={busy}>{busy ? t.saving : isGuest ? t.register : t.changePassword}</button>
        {!isGuest && <p className="hint">{t.otherDevices}</p>}
      </form>
    </section>
    <section className="setting">
      <button className="wide" disabled={busy} onClick={() => useStore.getState().clearSession()}>{t.leave}</button>
      <p className="hint">{isGuest ? t.leaveGuestHint : t.leaveHint}</p>
    </section>
  </>;
}
