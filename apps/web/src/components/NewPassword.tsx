import { useText } from "../i18n";

/** Two new-password boxes; the form checks that `new` and `confirm` match. */
export function NewPassword({ label }: { label: string }) {
  const { t } = useText();
  return <>
    <label>{label} <input type="password" name="new" autoComplete="new-password" required minLength={8}
      aria-describedby="new-password-hint" /></label>
    <p className="hint" id="new-password-hint">{t.passwordHint}</p>
    <label>{t.confirmPassword} <input type="password" name="confirm" autoComplete="new-password" required /></label>
  </>;
}
