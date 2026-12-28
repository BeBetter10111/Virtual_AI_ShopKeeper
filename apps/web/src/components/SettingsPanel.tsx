import { useShallow } from "zustand/react/shallow";
import { useText } from "../i18n";
import { useStore } from "../store/useStore";
import { LanguageSelect } from "./LanguageSelect";

export function SettingsPanel() {
  const { t } = useText();
  const { theme, highContrast, accessibilityMode, popups } = useStore(useShallow((state) => ({
    theme: state.theme,
    highContrast: state.highContrast,
    accessibilityMode: state.accessibilityMode,
    popups: state.popups,
  })));
  const { setTheme, setHighContrast, setAccessibilityMode, setPopup } = useStore.getState();

  return <>
    <section className="setting"><LanguageSelect /></section>
    <fieldset className="setting" disabled={highContrast}>
      <legend>{t.appearance}</legend>
      <div className="segments">{(["light", "dark", "system"] as const).map((value) =>
        <label key={value}><input type="radio" name="theme" checked={theme === value} onChange={() => setTheme(value)} />
          <span>{t.themes[value]}</span></label>)}</div>
      {highContrast && <p className="hint">{t.contrastOverrides}</p>}
    </fieldset>
    <fieldset className="setting">
      <legend>{t.accessibility}</legend>
      <label className="check"><input type="checkbox" checked={highContrast}
        onChange={(event) => setHighContrast(event.target.checked)} /> {t.highContrast}</label>
      <label className="check"><input type="checkbox" checked={accessibilityMode}
        onChange={(event) => setAccessibilityMode(event.target.checked)} /> {t.accessibilityMode}</label>
    </fieldset>
    <fieldset className="setting">
      <legend>{t.popups}</legend>
      {(["cart", "orders", "connection"] as const).map((group) =>
        <label key={group} className="check"><input type="checkbox" checked={popups[group]}
          onChange={(event) => setPopup(group, event.target.checked)} /> {t.popupGroups[group]}</label>)}
      <p className="hint">{t.popupsHint}</p>
    </fieldset>
    <p className="hint">{t.settingsSaved}</p>
  </>;
}
