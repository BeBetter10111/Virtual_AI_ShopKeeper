import { useText } from "../i18n";

/** The six-digit code from an email, sent as the form field `code`. */
export function CodeInput() {
  const { t } = useText();
  return <label>{t.emailCode} <input type="text" name="code" inputMode="numeric" autoComplete="one-time-code"
    pattern="[0-9]{6}" maxLength={6} title={t.emailCodeHint} required /></label>;
}
