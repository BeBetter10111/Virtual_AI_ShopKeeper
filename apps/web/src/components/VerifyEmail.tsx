import { useState, type FormEvent } from "react";
import { useText } from "../i18n";
import { api, describeError, failedField } from "../services/apiClient";
import { useStore } from "../store/useStore";
import { CodeInput } from "./CodeInput";

/** Asks an account to confirm its email. Shopping works without it. */
export function VerifyEmail() {
  const { t } = useText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSent(false);
    try {
      await action();
    } catch (failure) {
      setError(failedField(failure) === "code" ? t.codeInvalid : describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    void run(async () => {
      await api.verifyEmail(code);
      useStore.getState().notify(t.emailVerified, "success");
    });
  }

  return <section className="setting">
    <h3>{t.verifyEmail}</h3>
    <p className="hint">{t.verifyEmailHint}</p>
    {sent && <p className="notice" role="status">{t.codeSent}</p>}
    <form onSubmit={submit}>
      <CodeInput />
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="controls">
        <button className="primary" disabled={busy}>{t.verifyEmail}</button>
        <button type="button" className="quiet" disabled={busy} onClick={() => void run(async () => {
          await api.sendVerificationCode();
          setSent(true);
        })}>{t.sendNewCode}</button>
      </div>
    </form>
  </section>;
}
