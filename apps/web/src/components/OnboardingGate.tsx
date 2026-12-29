import { useState, type FormEvent } from "react";
import { useDarkMode } from "../hooks/useAppearance";
import { useText } from "../i18n";
import { api, ApiClientError, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";
import { Icon } from "./Icon";
import { LanguageSelect } from "./LanguageSelect";
import { ProductArt } from "./ProductArt";
import { ResetPassword } from "./ResetPassword";

export function OnboardingGate() {
  const { t } = useText();
  const dark = useDarkMode();
  const highContrast = useStore((state) => state.highContrast);
  const [register, setRegister] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const accessibility = useStore((state) => state.accessibilityMode);
  const setAccessibility = useStore((state) => state.setAccessibilityMode);

  async function enter(mode: "guest" | "account", form?: FormData) {
    setBusy(true);
    setError("");
    try {
      if (mode === "guest") {
        await api.createSession({ mode: "guest", accessibility_mode: accessibility });
      } else {
        const email = String(form?.get("email"));
        const password = String(form?.get("password"));
        if (register) {
          await api.register(email, password);
          useStore.getState().notify(t.accountCreated, "success");
        }
        else await api.createSession({ mode: "login", email, password, accessibility_mode: accessibility });
      }
    } catch (failure) {
      const code = failure instanceof ApiClientError ? failure.code : null;
      if (mode === "account" && register && code === "VALIDATION_ERROR") setError(t.registerFailed);
      else if (mode === "account" && (code === "UNAUTHORIZED" || code === "VALIDATION_ERROR")) setError(t.signInFailed);
      else setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="entrance">
      <div className="entrance-intro">
        <h1>Virtual AI Shopkeeper</h1>
        <p>{t.tagline}</p>
        <div className="entrance-art">
          <ProductArt name="Red Shirt" kind="shirt" />
          <ProductArt name="Denim Jacket" kind="jacket" />
          <ProductArt name="Khaki Chinos" kind="pants" />
          <ProductArt name="White Sneakers" kind="shoes" />
        </div>
      </div>
      <div className="entrance-form">
        <div className="entrance-tools">
          <LanguageSelect />
          {!highContrast && <button className="icon-button" aria-label={dark ? t.lightMode : t.darkMode}
            onClick={() => useStore.getState().setTheme(dark ? "light" : "dark")}><Icon name={dark ? "sun" : "moon"} /></button>}
        </div>
        <div>
          <button className="primary wide" disabled={busy} onClick={() => void enter("guest")}>{t.enterGuest}</button>
          <p className="hint">{t.guestHint}</p>
        </div>
        <label className="check"><input type="checkbox" checked={accessibility}
          onChange={(event) => setAccessibility(event.target.checked)} /> {t.accessibilityMode}</label>
        {error && <p className="alert" role="alert">{error}</p>}
        <details>
          <summary>{t.accountToggle}</summary>
          {resetting
            ? <ResetPassword onBack={() => setResetting(false)} />
            : <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              void enter("account", new FormData(event.currentTarget));
            }}>
              <label>{t.email} <input type="email" name="email" autoComplete="email" required /></label>
              <label>{t.password} <input type="password" name="password" autoComplete={register ? "new-password" : "current-password"}
                required minLength={register ? 8 : undefined} aria-describedby={register ? "password-hint" : undefined} /></label>
              {register && <p className="hint" id="password-hint">{t.passwordHint}</p>}
              <div className="controls">
                <button disabled={busy}>{register ? t.register : t.signIn}</button>
                <button type="button" className="quiet" disabled={busy} onClick={() => setRegister(!register)}>
                  {register ? t.haveAccount : t.needAccount}
                </button>
                {!register && <button type="button" className="quiet" disabled={busy} onClick={() => {
                  setError("");
                  setResetting(true);
                }}>{t.forgotPassword}</button>}
              </div>
            </form>}
        </details>
      </div>
    </main>
  );
}
