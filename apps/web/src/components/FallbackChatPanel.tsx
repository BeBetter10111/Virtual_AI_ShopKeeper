import type { VisualSearchResponse } from "@contracts";
import { useState, type FormEvent } from "react";
import { api, ApiClientError } from "../services/apiClient";
import { useStore } from "../store/useStore";

export function FallbackChatPanel({ sendText }: { sendText: (text: string, wantAudio: boolean) => boolean }) {
  const history = useStore((state) => state.subtitleHistory);
  const connection = useStore((state) => state.connectionStatus);
  const thinking = useStore((state) => state.assistant.thinking);
  const camera = useStore((state) => state.devicePermissions.camera);
  const openInspector = useStore((state) => state.openInspector);
  const [text, setText] = useState("");
  const [wantAudio, setWantAudio] = useState(false);
  const [results, setResults] = useState<VisualSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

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
      setError(failure instanceof ApiClientError ? failure.message : "Could not search this photo.");
    } finally {
      setSearching(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = text.trim();
    if (!message) return;
    if (sendText(message, wantAudio)) setText("");
  }

  return <section className="panel" aria-label="Shopkeeper chat">
    <h2>Ask the shopkeeper</h2>
    <div className="chat-log" role="log" aria-live="polite" aria-label="Conversation" tabIndex={0}>
      {history.map((line) => <p key={line.id}><strong>{line.speaker === "user" ? "You" : "Shopkeeper"}</strong> {line.text}</p>)}
      {thinking && <p>Thinking…</p>}
    </div>
    <form onSubmit={send}>
      <label>Message <textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={1000} rows={2} required /></label>
      <label className="check"><input type="checkbox" checked={wantAudio}
        onChange={(event) => setWantAudio(event.target.checked)} /> Read replies aloud</label>
      <button disabled={connection !== "connected" || !text.trim()}>Send</button>
    </form>
    <details open={camera === "denied" || camera === "unavailable" || undefined}>
      <summary>Search with a photo</summary>
      <form onSubmit={(event) => void search(event)}>
        <label>Product photo <input type="file" name="photo" accept="image/jpeg,image/png" required /></label>
        <label>What are you looking for? <input name="query" maxLength={200} /></label>
        <button disabled={searching}>{searching ? "Searching…" : "Find matches"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {results && <div aria-live="polite">
        <p>{results.detected_color_name}{results.quality_warning ? " · Try a better-lit photo" : ""}</p>
        {!results.matches.length && <p>No matches found.</p>}
        <ul>{[...results.matches, ...results.alternatives.filter((item) =>
          !results.matches.some((match) => match.product_id === item.product_id))].map((item) =>
          <li key={item.product_id}><button className="link-button" type="button"
            onClick={() => openInspector(item.product_id)}>{item.name}{item.in_stock ? "" : " (out of stock)"}</button></li>)}</ul>
      </div>}
    </details>
  </section>;
}
