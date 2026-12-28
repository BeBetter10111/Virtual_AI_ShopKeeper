import type { ClientMessage, ServerMessage } from "@contracts";
import type { ConnectionStatus } from "../store/useStore";

const SERVER_EVENTS = new Set([
  "SESSION_SYNC", "STT_TRANSCRIPT", "AGENT_RESPONSE_STREAM", "RESPONSE_CANCELLED",
  "UNITY_COMMAND", "UI_ACTION", "CART_UPDATED", "CV_QUALITY_WARNING", "HEARTBEAT", "ERROR",
]);
const HEARTBEAT_MS = 15_000;
const MAX_BUFFERED_BYTES = 256 * 1024;

export class SessionSocket {
  private socket: WebSocket | null = null;
  private reconnectTimer: number | undefined;
  private heartbeatTimer: number | undefined;
  private delay = 1_000;
  private stopped = false;

  constructor(
    private readonly sessionId: string,
    private readonly accessToken: string,
    private readonly onMessage: (message: ServerMessage) => void,
    private readonly onStatus: (status: ConnectionStatus) => void,
  ) {
    this.connect(false);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  send(message: ClientMessage): boolean {
    return this.sendFrame(JSON.stringify(message));
  }

  sendFrame(frame: string | ArrayBuffer): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN ||
        socket.bufferedAmount > MAX_BUFFERED_BYTES) return false;
    socket.send(frame);
    return true;
  }

  close(): void {
    this.stopped = true;
    window.clearTimeout(this.reconnectTimer);
    window.clearInterval(this.heartbeatTimer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.socket?.close();
    this.socket = null;
  }

  private connect(reconnecting: boolean): void {
    this.onStatus(reconnecting ? "reconnecting" : "connecting");
    const url = new URL("/ws/v1/session/" + encodeURIComponent(this.sessionId), location.origin);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("token", this.accessToken);
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.heartbeatTimer = window.setInterval(this.heartbeat, HEARTBEAT_MS);
    };
    socket.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (this.socket !== socket || typeof data !== "string") return;
      try {
        const message = JSON.parse(data) as Partial<ServerMessage> | null;
        if (!message?.type || !SERVER_EVENTS.has(message.type) ||
            !Number.isFinite(message.timestamp) || !message.payload ||
            typeof message.payload !== "object") return;
        this.onMessage(message as ServerMessage);
        if (message.type === "SESSION_SYNC") {
          this.delay = 1_000;
          this.onStatus("connected");
        }
      } catch (error) {
        console.warn("Invalid shopkeeper message", error);
      }
    };
    socket.onclose = ({ code }) => {
      if (this.socket !== socket || this.stopped) return;
      this.socket = null;
      window.clearInterval(this.heartbeatTimer);
      if (code === 4401 || code === 4403) {
        this.onStatus("disconnected");
        return;
      }
      this.onStatus("reconnecting");
      this.reconnectTimer = window.setTimeout(() => this.connect(true), this.delay);
      this.delay = Math.min(this.delay * 2, 15_000);
    };
  }

  private heartbeat = (): void => {
    this.send({ type: "HEARTBEAT", timestamp: Date.now(), payload: {} });
  };

  private onVisibility = (): void => {
    if (document.visibilityState === "visible") this.heartbeat();
  };
}
