import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useText } from "../i18n";
import { useStore } from "../store/useStore";
import { LanguageSelect } from "./LanguageSelect";

export function AccessibilityHUD() {
  const { t } = useText();
  const menu = useRef<HTMLDetailsElement>(null);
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
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);

  return <>
    <LanguageSelect />
    <details className="menu" ref={menu} onKeyDown={(event) => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }}>
      <summary>{t.accessibility}</summary>
      <div className="menu-body">
        <label className="check"><input type="checkbox" checked={accessibilityMode}
          onChange={(event) => useStore.getState().setAccessibilityMode(event.target.checked)} /> {t.accessibilityMode}</label>
        <label className="check"><input type="checkbox" checked={highContrast}
          onChange={(event) => useStore.getState().setHighContrast(event.target.checked)} /> {t.highContrast}</label>
      </div>
    </details>
    <div className="toasts" aria-live="polite">{toasts.map((toast) =>
      <p key={toast.id} className={"toast-" + toast.level}>{toast.message}</p>)}</div>
  </>;
}
