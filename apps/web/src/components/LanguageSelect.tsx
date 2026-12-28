import { useText } from "../i18n";
import { useStore } from "../store/useStore";

export function LanguageSelect() {
  const { t, language } = useText();
  return <label className="inline">
    <span>{t.language}</span>
    <select value={language}
      onChange={(event) => useStore.getState().setLanguage(event.target.value === "vi" ? "vi" : "en")}>
      <option value="vi" lang="vi">Tiếng Việt</option><option value="en" lang="en">English</option>
    </select>
  </label>;
}
