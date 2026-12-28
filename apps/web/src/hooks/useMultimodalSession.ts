import type { CvFrameRoiMessage, ServerMessage } from "@contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { unityBridge } from "../bridge/unityBridge";
import { getText } from "../i18n";
import { AudioStreamer, type AudioMode } from "../services/audioStreamer";
import { SessionSocket } from "../services/wsClient";
import { useStore } from "../store/useStore";

export function useMultimodalSession() {
  const { sessionId, accessToken } = useStore((state) => state.session);
  const socket = useRef<SessionSocket | null>(null);
  const audio = useRef<AudioStreamer | null>(null);
  const [audioMode, setAudioMode] = useState<AudioMode>("off");
  const microphoneRequest = useRef({ version: 0 });

  useEffect(() => {
    if (!sessionId || !accessToken) return;
    const microphone = microphoneRequest.current;
    let activeResponse: string | null = null;
    let lastChunk = -1;
    const cancelled = new Set<string>();
    const store = useStore.getState;
    const stopResponse = (responseId: string, sendInterrupt: boolean) => {
      cancelled.add(responseId);
      if (cancelled.size > 64) {
        const oldest = cancelled.values().next().value;
        if (oldest) cancelled.delete(oldest);
      }
      if (sendInterrupt) {
        socket.current?.send({
          type: "BARGE_IN_INTERRUPT", timestamp: Date.now(), payload: { response_id: responseId },
        });
      }
      if (activeResponse !== responseId) return;
      audio.current?.stopPlayback();
      unityBridge.stopSpeaking(responseId);
      activeResponse = null;
      store().setAssistant({ activeResponseId: null, speaking: false, thinking: false });
    };

    const stream = new AudioStreamer(
      (frame) => socket.current?.sendFrame(frame) ?? false,
      (mode) => {
        if (socket.current?.send({
          type: "AUDIO_END", timestamp: Date.now(), payload: { audio_mode: mode },
        })) store().setAssistant({ thinking: true });
      },
      () => { if (activeResponse) stopResponse(activeResponse, true); },
      () => {
        stream.stopCapture();
        setAudioMode("off");
        store().setDevicePermission("microphone", "unavailable");
      },
    );
    audio.current = stream;
    const receive = (message: ServerMessage) => {
      switch (message.type) {
        case "SESSION_SYNC":
          store().setCart(message.payload.cart);
          store().setPlayer({
            aisle: message.payload.spatial.current_aisle,
            gazeProductId: null,
          });
          store().setPlayerPosition(message.payload.spatial.position);
          break;
        case "STT_TRANSCRIPT":
          if (message.payload.is_final) {
            store().showSubtitle({ text: message.payload.text, speaker: "user", isFinal: true });
          }
          break;
        case "AGENT_RESPONSE_STREAM": {
          const chunk = message.payload;
          const responseId = chunk.response_id;
          if (cancelled.has(responseId)) return;
          if (activeResponse !== responseId) {
            if (activeResponse) stopResponse(activeResponse, false);
            activeResponse = responseId;
            lastChunk = -1;
          }
          if (chunk.chunk_seq <= lastChunk) return;
          lastChunk = chunk.chunk_seq;
          store().setAssistant({ activeResponseId: responseId, thinking: false });
          store().appendAgentSubtitle(responseId, chunk.text, chunk.is_final);
          if (chunk.avatar_animation) unityBridge.playAnimation(chunk.avatar_animation);
          stream.play(chunk, (latency) => {
            store().setAssistant({ speaking: true });
            unityBridge.feedVisemes(responseId, chunk.chunk_seq, latency, chunk.visemes);
          }, () => {
            if (!chunk.is_final || activeResponse !== responseId) return;
            stopResponse(responseId, false);
          });
          break;
        }
        case "RESPONSE_CANCELLED":
          stopResponse(message.payload.response_id, false);
          break;
        case "UNITY_COMMAND":
          if (!cancelled.has(message.payload.response_id)) {
            unityBridge.sendAll(message.payload.commands);
          }
          break;
        case "UI_ACTION":
          switch (message.payload.action) {
            case "OPEN_PRODUCT_INSPECTOR":
              store().openInspector(message.payload.product_id);
              break;
            case "OPEN_CHECKOUT":
              store().openCheckout();
              break;
            case "CLOSE_MODAL":
              store().closeInspector();
              store().closeCheckout();
              break;
          }
          break;
        case "CART_UPDATED":
          store().setCart(message.payload);
          break;
        case "CV_QUALITY_WARNING":
          store().notify(message.payload.warning === "LOW_LIGHT"
            ? getText().lowLight : getText().overexposed, "warning");
          break;
        case "ERROR":
          // A failed answer belongs in the conversation, where it stays readable.
          if (store().assistant.thinking && message.payload.code === "INTERNAL") {
            store().showSubtitle({ text: getText().chatFailed, speaker: "agent", isFinal: true });
          } else {
            store().notify(message.payload.message, "warning");
          }
          store().setAssistant({ thinking: false });
          break;
      }
    };
    const connection = new SessionSocket(sessionId, accessToken, receive, (status) => {
      store().setConnectionStatus(status);
      if (status === "disconnected" || status === "reconnecting") {
        if (activeResponse) stopResponse(activeResponse, false);
        store().setAssistant({ thinking: false });
      }
    });
    socket.current = connection;
    const unsubscribe = unityBridge.on("ON_PLAYER_MOVED", (payload) => {
      connection.send({ type: "PLAYER_TELEMETRY", timestamp: Date.now(), payload });
    });
    return () => {
      microphone.version++;
      connection.close();
      socket.current = null;
      stream.dispose();
      audio.current = null;
      setAudioMode("off"); // a new token (password change) rebuilds the audio stream
      unsubscribe();
      store().setConnectionStatus("idle");
      store().setAssistant({ thinking: false, speaking: false, activeResponseId: null });
    };
  }, [sessionId, accessToken]);

  const changeAudioMode = useCallback(async (mode: AudioMode) => {
    const request = ++microphoneRequest.current.version;
    const stream = audio.current;
    if (!stream) return;
    stream.stopCapture();
    setAudioMode("off");
    if (mode === "off") return;
    try {
      if (await stream.startCapture(mode) && request === microphoneRequest.current.version) {
        useStore.getState().setDevicePermission("microphone", "granted");
        setAudioMode(mode);
      }
    } catch (error) {
      if (request !== microphoneRequest.current.version) return;
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      useStore.getState().setDevicePermission("microphone", denied ? "denied" : "unavailable");
    }
  }, []);

  const pushToTalk = useCallback((pressed: boolean) => audio.current?.pushToTalk(pressed), []);
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (audioMode !== "ptt" || event.code !== "Space" || event.repeat ||
          (event.target instanceof HTMLElement &&
           event.target.closest("input, select, textarea, button, [contenteditable], dialog"))) return;
      event.preventDefault();
      pushToTalk(true);
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") pushToTalk(false);
    };
    const blur = () => pushToTalk(false);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    };
  }, [audioMode, pushToTalk]);

  const sendText = useCallback((text: string, wantAudio: boolean) => {
    const store = useStore.getState();
    const sent = socket.current?.send({
      type: "TEXT_MESSAGE", timestamp: Date.now(),
      payload: { text, language: store.language, want_audio: wantAudio },
    }) ?? false;
    if (sent) {
      if (wantAudio) void audio.current?.unlock().catch(() => {});
      store.showSubtitle({ text, speaker: "user", isFinal: true });
      store.setAssistant({ thinking: true });
    }
    return sent;
  }, []);

  const sendRoi = useCallback((payload: CvFrameRoiMessage["payload"]) => {
    socket.current?.send({ type: "CV_FRAME_ROI", timestamp: Date.now(), payload });
  }, []);

  return { audioMode, changeAudioMode, pushToTalk, sendText, sendRoi };
}
