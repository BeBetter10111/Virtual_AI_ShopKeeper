import { useState, type FormEvent } from "react";
import { api, ApiClientError } from "../services/apiClient";
import { useStore } from "../store/useStore";

export function OnboardingGate() {
  const [register, setRegister] = useState(false);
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
        if (register) await api.register(email, password);
        else await api.createSession({ mode: "login", email, password, accessibility_mode: accessibility });
      }
    } catch (failure) {
      setError(failure instanceof ApiClientError ? failure.message : "Could not enter the store. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="entrance">
      <h1>Virtual AI Shopkeeper</h1>
      <p>Explore the store with voice, text, or the product catalog.</p>
      <label className="check"><input type="checkbox" checked={accessibility}
        onChange={(event) => setAccessibility(event.target.checked)} /> Enable accessibility mode</label>
      <button className="primary" disabled={busy} onClick={() => void enter("guest")}>Enter as guest</button>
      <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void enter("account", new FormData(event.currentTarget));
      }}>
        <h2>{register ? "Create an account" : "Sign in"}</h2>
        <label>Email <input type="email" name="email" autoComplete="email" required /></label>
        <label>Password <input type="password" name="password" autoComplete={register ? "new-password" : "current-password"}
          required minLength={register ? 8 : undefined} /></label>
        <div className="controls">
          <button disabled={busy}>{register ? "Register" : "Sign in"}</button>
          <button type="button" disabled={busy} onClick={() => setRegister(!register)}>
            {register ? "I have an account" : "Create account"}
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
