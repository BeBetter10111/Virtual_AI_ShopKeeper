import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useText } from "../i18n";
import { useStore } from "../store/useStore";
import { Icon } from "./Icon";

/** The panel that slides in beside the navigation. Escape and the backdrop close it. */
export function Drawer({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useStore((state) => state.closePanel);
  // A layout effect closes the dialog while it is still on the page, so the browser can
  // return keyboard focus to the button that opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (document.pointerLockElement) document.exitPointerLock();
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} className="drawer" aria-labelledby="drawer-title"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="drawer-body">
      <div className="modal-heading">
        <h2 id="drawer-title">{title}</h2>
        <button className="icon-button" aria-label={t.close} onClick={close}><Icon name="close" /></button>
      </div>
      {children}
    </div>
  </dialog>;
}
