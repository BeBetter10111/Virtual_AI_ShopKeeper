import { useState, type FormEvent } from "react";
import { useText } from "../i18n";
import { api, ApiClientError, describeError, failedField } from "../services/apiClient";
import { useStore } from "../store/useStore";
import { CodeInput } from "./CodeInput";
import { NewPassword } from "./NewPassword";

/** Forgot password: ask for a code by email, then set a new password with it. */
export function ResetPassword({ onBack }: { onBack: () => void }) {
  const { t } = useText();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function requestCode() {
    if (busy) return;
    setBusy(true);
    setError("");
    setSent(false);
    try {
      await api.forgotPassword(email);
      setSent(true);
      setStep("code");
    } catch (failure) {
      setError(describeError(failure));
      // A code was requested a moment ago, so let the shopper enter it.
      if (failure instanceof ApiClientError && failure.code === "RATE_LIMITED") setStep("code");
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(form: FormData) {
    if (busy) return;
    const value = (name: string) => String(form.get(name) ?? "");
    setError("");
    if (value("new") !== value("confirm")) {
      setError(t.passwordMismatch);
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(email, value("code"), value("new"));
      useStore.getState().notify(t.passwordChanged, "success");
    } catch (failure) {
      setError(failedField(failure) === "code" ? t.codeInvalid : describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "email") void requestCode();
    else void submitPassword(new FormData(event.currentTarget));
  }

  return <form onSubmit={submit}>
    {step === "email" && <p className="hint">{t.forgotHint}</p>}
    <label>{t.email} <input type="email" name="email" autoComplete="username" required value={email}
      readOnly={step === "code"} onChange={(event) => setEmail(event.target.value)} /></label>
    {sent && <p className="notice" role="status">{t.resetSent}</p>}
    {step === "code" && <><CodeInput /><NewPassword label={t.newPassword} /></>}
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="controls">
      <button disabled={busy}>{step === "email" ? t.sendCode : t.resetPassword}</button>
      {step === "code" && <button type="button" className="quiet" disabled={busy}
        onClick={() => void requestCode()}>{t.sendNewCode}</button>}
      <button type="button" className="quiet" disabled={busy} onClick={onBack}>{t.backToSignIn}</button>
    </div>
  </form>;
}
