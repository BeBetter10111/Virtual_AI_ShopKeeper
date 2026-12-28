import { useEffect } from "react";
import { useText } from "../i18n";
import { useStore, type Toast } from "../store/useStore";
import { Icon } from "./Icon";

const VISIBLE_MS = 6_000;

function ToastItem({ id, level, message }: Toast) {
  const { t } = useText();
  const dismiss = useStore((state) => state.dismissToast);
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(id), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [id, dismiss]);
  return <div className={"toast toast-" + level}>
    <p>{message}</p>
    <button className="icon-button" aria-label={t.dismiss} onClick={() => dismiss(id)}><Icon name="close" /></button>
  </div>;
}

/** Pop-up messages. Each one also stays in the notifications panel. */
export function Toasts() {
  const toasts = useStore((state) => state.toasts);
  return <div className="toasts" aria-live="polite">{toasts.map((toast) => <ToastItem key={toast.id} {...toast} />)}</div>;
}
