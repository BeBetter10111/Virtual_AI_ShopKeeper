import { useEffect, useState } from "react";
import { useText } from "../i18n";
import { useStore } from "../store/useStore";

export function NotificationsPanel() {
  const { t, dateTime } = useText();
  const notices = useStore((state) => state.notices);
  const { markNoticesRead, clearNotices } = useStore.getState();
  // Opening the panel marks everything read; what was new stays marked while it is open.
  const [fresh] = useState(() => new Set(notices.filter((notice) => !notice.read).map((notice) => notice.id)));
  useEffect(() => { markNoticesRead(); }, [notices, markNoticesRead]);

  if (!notices.length) return <div className="empty"><strong>{t.noticesEmpty}</strong><p>{t.noticesEmptyHint}</p></div>;
  return <>
    <ul className="entries">{[...notices].reverse().map((notice) =>
      <li key={notice.id} className={"entry entry-" + notice.level}>
        <p>{fresh.has(notice.id) && <span className="tag">{t.newNotice}</span>}{notice.message}</p>
        <time className="hint" dateTime={new Date(notice.at).toISOString()}>{dateTime(notice.at)}</time>
      </li>)}</ul>
    <button onClick={clearNotices}>{t.clearNotices}</button>
  </>;
}
