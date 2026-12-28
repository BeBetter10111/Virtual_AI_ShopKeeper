import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useText } from "../i18n";
import { useStore } from "../store/useStore";
import { LanguageSelect } from "./LanguageSelect";

export function AccessibilityHUD() {
  const { t } = useText();
  const { highContrast, accessibilityMode, toasts } = useStore(useShallow((state) => ({
    highContrast: state.highContrast,
    accessibilityMode: state.accessibilityMode,
    toasts: state.toasts,
  })));
  useEffect(() => {
    if (!toasts.length) return;
    const timer = window.setTimeout(() => useStore.getState().dismissToast(toasts[0].id), 6_000);
    return () => window.clearTimeout(timer);
  }, [toasts]);

  return <>
    <LanguageSelect />
    <details className="menu">
      <summary>{t.accessibility}</summary>
      <div className="menu-body">
        <label className="check"><input type="checkbox" checked={accessibilityMode}
          onChange={(event) => useStore.getState().setAccessibilityMode(event.target.checked)} /> {t.accessibilityMode}</label>
        <label className="check"><input type="checkbox" checked={highContrast}
          onChange={(event) => useStore.getState().setHighContrast(event.target.checked)} /> {t.highContrast}</label>
      </div>
    </details>
    <div className="toasts" aria-live="polite">{toasts.map((toast) =>
      <p key={toast.id}>{toast.message}</p>)}</div>
  </>;
}
