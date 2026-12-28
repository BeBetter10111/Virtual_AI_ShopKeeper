import type { VisualSearchResponse } from "@contracts";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useText } from "../i18n";
import { api, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";

interface Props {
  sendText: (text: string, wantAudio: boolean) => boolean;
  /** Microphone and camera controls, shown under the message box. */
  children: ReactNode;
}

export function FallbackChatPanel({ sendText, children }: Props) {
  const { t } = useText();
  const history = useStore((state) => state.subtitleHistory);
  const connection = useStore((state) => state.connectionStatus);
  const thinking = useStore((state) => state.assistant.thinking);
  const camera = useStore((state) => state.devicePermissions.camera);
  const openInspector = useStore((state) => state.openInspector);
  const log = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [wantAudio, setWantAudio] = useState(false);
  const [results, setResults] = useState<VisualSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const connected = connection === "connected";

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, thinking]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const image = form.get("photo");
    if (!(image instanceof File) || !image.size) return;
    setSearching(true);
    setResults(null);
    setError("");
    try {
      setResults(await api.visualSearch(image, String(form.get("query") ?? "").trim()));
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setSearching(false);
    }
  }

  function send() {
    const message = text.trim();
    if (connected && message && sendText(message, wantAudio)) setText("");
  }

  return <section className="panel" id="assistant" tabIndex={-1} aria-label={t.assistant}>
    <h2>{t.assistant}</h2>
    <div className="chat-log" ref={log} role="log" aria-live="polite" aria-label={t.conversation} tabIndex={0}>
      {!history.length && <p className="bubble">{t.greeting}</p>}
      {history.map((line) => <p key={line.id} className={line.speaker === "user" ? "bubble mine" : "bubble"}>
        <span className="sr-only">{line.speaker === "user" ? t.you : t.shopkeeper}: </span>{line.text}</p>)}
      {thinking && <p className="bubble pending">{t.thinking}</p>}
    </div>
    {!history.length && <div className="chips">{t.suggestions.map((suggestion) =>
      <button key={suggestion} className="chip" disabled={!connected}
        onClick={() => sendText(suggestion, wantAudio)}>{suggestion}</button>)}</div>}
    <form className="composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <textarea aria-label={t.message} placeholder={t.messagePlaceholder} value={text} maxLength={1000} rows={1} required
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // An input method uses Enter to accept a word; that must not send the message.
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          send();
        }} />
      <button className="primary" disabled={!connected || !text.trim()}>{t.send}</button>
    </form>
    <label className="check"><input type="checkbox" checked={wantAudio}
      onChange={(event) => setWantAudio(event.target.checked)} /> {t.readAloud}</label>
    {children}
    <details open={camera === "denied" || camera === "unavailable" || undefined}>
      <summary>{t.photoSearch}</summary>
      <form onSubmit={(event) => void search(event)}>
        <label>{t.photo} <input type="file" name="photo" accept="image/jpeg,image/png" required /></label>
        <label>{t.photoQuery} <input name="query" maxLength={200} /></label>
        <button disabled={searching}>{searching ? t.searching : t.findMatches}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
      {results && <div className="results" aria-live="polite">
        <p>{t.detectedColor(results.detected_color_name)}{results.quality_warning ? ` · ${t.betterPhoto}` : ""}</p>
        {!results.matches.length && <p>{t.noMatches}</p>}
        <ul>{[...results.matches, ...results.alternatives.filter((item) =>
          !results.matches.some((match) => match.product_id === item.product_id))].map((item) =>
          <li key={item.product_id}><button className="link-button" type="button"
            onClick={() => openInspector(item.product_id)}>{item.name}{item.in_stock ? "" : ` (${t.outOfStock})`}</button></li>)}</ul>
      </div>}
    </details>
  </section>;
}
