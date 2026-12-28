import {
  AVATAR_ANIMATIONS,
  VISEMES,
  type AvatarAnimation,
  type GraphicsQuality,
  type ProductId,
  type StoreLayout,
  type UnityCommand,
  type UnityEvent,
  type UnityEventName,
  type VisemeFrame,
  type WaypointId,
} from "@contracts";
import { useStore } from "../store/useStore";

// React -> Unity:  instance.SendMessage("WebGLBridgeController", "DispatchCommand", json)
// Unity -> React:  BrowserEvents.jslib calls window.onUnityEvent(eventName, payloadJson)
//
// TypeScript types disappear at runtime, so both directions are checked here against
// the shapes in packages/shared-contracts (unknown fields are rejected, like the JSON
// Schemas' additionalProperties: false). Anything that fails is logged and dropped.

export const BRIDGE_OBJECT_NAME = "WebGLBridgeController";
export const BRIDGE_METHOD = "DispatchCommand";

// --- Runtime validation ----------------------------------------------------------

/** Returns null when the value is valid, otherwise a short reason. */
type Check = (value: unknown) => string | null;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const PRODUCT_ID = /^prod_[A-Za-z0-9_]+$/;
const WAYPOINT_ID = /^WP_[A-Z0-9_]+$/;

const string: Check = (v) => (typeof v === "string" ? null : "expected a string");
const number: Check = (v) =>
  typeof v === "number" && Number.isFinite(v) ? null : "expected a number";
const nonNegNumber: Check = (v) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0
    ? null
    : "expected a number >= 0";
const nonNegInt: Check = (v) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0
    ? null
    : "expected an integer >= 0";
const productId: Check = (v) =>
  typeof v === "string" && PRODUCT_ID.test(v) ? null : "expected a product id";
const waypointId: Check = (v) =>
  typeof v === "string" && WAYPOINT_ID.test(v) ? null : "expected a waypoint id";

const nullable =
  (check: Check): Check =>
  (v) =>
    v === null ? null : check(v);

const oneOf =
  (allowed: readonly string[]): Check =>
  (v) =>
    typeof v === "string" && allowed.includes(v)
      ? null
      : `expected one of ${allowed.join(", ")}`;

const arrayOf =
  (check: Check): Check =>
  (v) => {
    if (!Array.isArray(v)) return "expected an array";
    for (const [index, item] of v.entries()) {
      const problem = check(item);
      if (problem) return `[${index}]: ${problem}`;
    }
    return null;
  };

function object(shape: Record<string, Check>, optional: readonly string[] = []): Check {
  return (value) => {
    if (!isRecord(value)) return "expected an object";
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(shape, key)) return `unexpected field "${key}"`;
    }
    for (const [key, check] of Object.entries(shape)) {
      if (!Object.hasOwn(value, key)) {
        if (optional.includes(key)) continue;
        return `missing field "${key}"`;
      }
      const problem = check(value[key]);
      if (problem) return `${key}: ${problem}`;
    }
    return null;
  };
}

const vector3 = object({ x: number, y: number, z: number });

const storeLayout = object({
  shelves: arrayOf(
    object({
      waypoint_id: waypointId,
      aisle_code: string,
      position: vector3,
      products: arrayOf(
        object(
          {
            product_id: productId,
            unity_prefab_id: string,
            glb_model_url: nullable(string),
            name: string,
            base_price: nonNegInt,
          },
          ["glb_model_url"],
        ),
      ),
    }),
  ),
  checkout_waypoint_id: waypointId,
});

const graphicsLevels = ["Low", "Medium", "High"] as const;

const COMMAND_PAYLOAD_CHECKS: Record<UnityCommand["action"], Check> = {
  INIT_STORE_LAYOUT: storeLayout,
  NAVIGATE_TO_WAYPOINT: object({ waypoint_id: waypointId, stop_distance_m: nonNegNumber }, [
    "stop_distance_m",
  ]),
  CANCEL_NAVIGATION: object({}),
  HIGHLIGHT_PRODUCTS: object({ product_ids: arrayOf(productId), duration_ms: nonNegInt }, [
    "duration_ms",
  ]),
  PLAY_AVATAR_ANIMATION: object({ animation: oneOf(AVATAR_ANIMATIONS) }),
  FEED_VISEME_DATA: object({
    response_id: string,
    chunk_seq: nonNegInt,
    playback_latency_ms: nonNegNumber,
    visemes: arrayOf(object({ time_ms: nonNegInt, viseme: oneOf(VISEMES) })),
  }),
  STOP_SPEAKING: object({ response_id: string }),
  SET_GRAPHICS_QUALITY: object({ level: oneOf(graphicsLevels) }),
  UPDATE_CART_BADGE: object({ item_count: nonNegInt, total_amount: nonNegInt }),
};

const EVENT_PAYLOAD_CHECKS: Record<UnityEventName, Check> = {
  ON_STORE_READY: object({}),
  ON_PLAYER_MOVED: object({
    position: vector3,
    yaw: number,
    pitch: number,
    current_aisle: nullable(string),
    gaze_target_product_id: nullable(productId),
  }),
  ON_PRODUCT_INSPECT_CLICKED: object({ product_id: productId }),
  ON_WAYPOINT_ARRIVED: object({ waypoint_id: waypointId }),
  ON_NAVIGATION_FAILED: object({
    waypoint_id: string,
    reason: oneOf(["UNREACHABLE", "CANCELLED", "UNKNOWN_WAYPOINT"]),
  }),
  ON_FPS_DROP_DETECTED: object({
    fps: nonNegNumber,
    duration_ms: nonNegInt,
    applied_quality: oneOf(graphicsLevels),
  }),
  ON_CHECKOUT_COUNTER_ENTERED: object({}),
};

/** Why a command may not be sent to Unity, or null if it is valid. */
export function validateCommand(command: unknown): string | null {
  if (!isRecord(command)) return "expected an object";
  const keys = Object.keys(command);
  if (keys.length !== 2 || !keys.includes("action") || !keys.includes("payload")) {
    return 'expected exactly "action" and "payload"';
  }
  const action = command.action;
  if (typeof action !== "string" || !Object.hasOwn(COMMAND_PAYLOAD_CHECKS, action)) {
    return `unknown action ${JSON.stringify(action)}`;
  }
  const check = COMMAND_PAYLOAD_CHECKS[action as UnityCommand["action"]];
  const problem = check(command.payload);
  return problem ? `payload: ${problem}` : null;
}

export type ParsedEvent =
  | { ok: true; event: UnityEvent }
  | { ok: false; reason: string };

/** Unity's JsonUtility cannot write null for a string, so it sends "" instead. */
function normalizePayload(name: UnityEventName, payload: unknown): unknown {
  if (name === "ON_PLAYER_MOVED" && isRecord(payload)) {
    return {
      ...payload,
      current_aisle: payload.current_aisle === "" ? null : payload.current_aisle,
      gaze_target_product_id:
        payload.gaze_target_product_id === "" ? null : payload.gaze_target_product_id,
    };
  }
  return payload;
}

/** Validates an event as delivered by BrowserEvents.jslib (name + JSON string). */
export function parseEvent(name: unknown, rawPayload: unknown): ParsedEvent {
  if (typeof name !== "string" || !Object.hasOwn(EVENT_PAYLOAD_CHECKS, name)) {
    return { ok: false, reason: `unknown event ${JSON.stringify(name)}` };
  }
  const eventName = name as UnityEventName;

  let payload: unknown = rawPayload;
  if (typeof rawPayload === "string") {
    try {
      payload = rawPayload.trim() === "" ? {} : JSON.parse(rawPayload);
    } catch {
      return { ok: false, reason: "payload is not valid JSON" };
    }
  }
  payload = normalizePayload(eventName, payload);

  const problem = EVENT_PAYLOAD_CHECKS[eventName](payload);
  if (problem) return { ok: false, reason: `payload: ${problem}` };
  return { ok: true, event: { event: eventName, payload } as unknown as UnityEvent };
}

// --- Bridge ----------------------------------------------------------------------

/** The part of Unity's WebGL instance object that the bridge uses. */
export interface UnityInstanceLike {
  SendMessage: (objectName: string, methodName: string, value?: string | number) => void;
  Quit?: () => Promise<void>;
}

export interface BridgeLogger {
  warn: (message: string, detail?: unknown) => void;
}

/** "unavailable": Unity is not loaded (or the call failed); "rejected": invalid. */
export type SendResult = "sent" | "rejected" | "unavailable";

type EventPayload<E extends UnityEventName> = Extract<UnityEvent, { event: E }>["payload"];
type Listener = (payload: unknown) => void;
type EventHost = { onUnityEvent?: (eventName: unknown, payload: unknown) => void };

const MESSAGES = {
  vi: {
    unreachable: "Mình không đi tới được vị trí đó.",
    lowQuality: "Đã giảm chất lượng đồ họa để chạy mượt hơn.",
  },
  en: {
    unreachable: "I could not get to that spot.",
    lowQuality: "Graphics quality was lowered to keep things smooth.",
  },
} as const;

export class UnityBridge {
  private instance: UnityInstanceLike | null = null;
  private readonly listeners = new Map<UnityEventName, Set<Listener>>();
  private installed: ((eventName: unknown, payload: unknown) => void) | null = null;

  constructor(private readonly logger: BridgeLogger = console) {}

  get isAttached(): boolean {
    return this.instance !== null;
  }

  attach(instance: UnityInstanceLike): void {
    this.instance = instance;
  }

  detach(): void {
    this.instance = null;
  }

  /** Makes `window.onUnityEvent` (called by BrowserEvents.jslib) reach this bridge. */
  install(): void {
    const host = globalThis as unknown as EventHost;
    const handler = (eventName: unknown, payload: unknown): void => {
      this.handleEvent(eventName, payload);
    };
    this.installed = handler;
    host.onUnityEvent = handler;
  }

  uninstall(): void {
    const host = globalThis as unknown as EventHost;
    if (this.installed !== null && host.onUnityEvent === this.installed) {
      delete host.onUnityEvent;
    }
    this.installed = null;
  }

  /** Releases everything: listeners, the global hook and the Unity instance. */
  dispose(): void {
    this.uninstall();
    this.detach();
    this.listeners.clear();
  }

  // -- React -> Unity --

  send(command: UnityCommand): SendResult {
    return this.sendUntrusted(command);
  }

  /** For commands that come from outside this app (for example the server). */
  sendUntrusted(command: unknown): SendResult {
    let json: string;
    try {
      json = JSON.stringify(command);
    } catch {
      this.logger.warn("[unityBridge] command dropped: not serialisable");
      return "rejected";
    }
    // Validate what Unity will actually receive (undefined fields are gone by now).
    const problem = validateCommand(JSON.parse(json) as unknown);
    if (problem) {
      this.logger.warn(`[unityBridge] command dropped: ${problem}`, command);
      return "rejected";
    }
    if (this.instance === null) {
      this.logger.warn("[unityBridge] command not sent: Unity is not loaded");
      return "unavailable";
    }
    try {
      this.instance.SendMessage(BRIDGE_OBJECT_NAME, BRIDGE_METHOD, json);
    } catch (error) {
      this.logger.warn("[unityBridge] SendMessage failed", error);
      return "unavailable";
    }
    return "sent";
  }

  /** Sends commands in order; returns how many were sent. */
  sendAll(commands: readonly unknown[]): number {
    let sent = 0;
    for (const command of commands) {
      if (this.sendUntrusted(command) === "sent") sent += 1;
    }
    return sent;
  }

  initStoreLayout(layout: StoreLayout): SendResult {
    return this.send({ action: "INIT_STORE_LAYOUT", payload: layout });
  }

  navigateToWaypoint(waypointId: WaypointId, stopDistanceM?: number): SendResult {
    return this.send({
      action: "NAVIGATE_TO_WAYPOINT",
      payload:
        stopDistanceM === undefined
          ? { waypoint_id: waypointId }
          : { waypoint_id: waypointId, stop_distance_m: stopDistanceM },
    });
  }

  cancelNavigation(): SendResult {
    return this.send({ action: "CANCEL_NAVIGATION", payload: {} });
  }

  highlightProducts(productIds: ProductId[], durationMs?: number): SendResult {
    return this.send({
      action: "HIGHLIGHT_PRODUCTS",
      payload:
        durationMs === undefined
          ? { product_ids: productIds }
          : { product_ids: productIds, duration_ms: durationMs },
    });
  }

  playAnimation(animation: AvatarAnimation): SendResult {
    return this.send({ action: "PLAY_AVATAR_ANIMATION", payload: { animation } });
  }

  feedVisemes(
    responseId: string,
    chunkSeq: number,
    playbackLatencyMs: number,
    visemes: VisemeFrame[],
  ): SendResult {
    return this.send({
      action: "FEED_VISEME_DATA",
      payload: {
        response_id: responseId,
        chunk_seq: chunkSeq,
        playback_latency_ms: playbackLatencyMs,
        visemes,
      },
    });
  }

  stopSpeaking(responseId: string): SendResult {
    return this.send({ action: "STOP_SPEAKING", payload: { response_id: responseId } });
  }

  setGraphicsQuality(level: GraphicsQuality): SendResult {
    return this.send({ action: "SET_GRAPHICS_QUALITY", payload: { level } });
  }

  updateCartBadge(itemCount: number, totalAmount: number): SendResult {
    return this.send({
      action: "UPDATE_CART_BADGE",
      payload: { item_count: itemCount, total_amount: totalAmount },
    });
  }

  // -- Unity -> React --

  /** Subscribes to one kind of event; returns the function that unsubscribes. */
  on<E extends UnityEventName>(
    event: E,
    handler: (payload: EventPayload<E>) => void,
  ): () => void {
    const set = this.listeners.get(event) ?? new Set<Listener>();
    const listener: Listener = (payload) => handler(payload as EventPayload<E>);
    set.add(listener);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener);
    };
  }

  /** Entry point for events from Unity. Returns false if the event was dropped. */
  handleEvent(name: unknown, rawPayload: unknown): boolean {
    const parsed = parseEvent(name, rawPayload);
    if (!parsed.ok) {
      this.logger.warn(`[unityBridge] event dropped: ${parsed.reason}`, { name });
      return false;
    }
    this.applyStoreEffects(parsed.event);
    for (const listener of this.listeners.get(parsed.event.event) ?? []) {
      try {
        listener(parsed.event.payload);
      } catch (error) {
        // A faulty listener must never break the call coming from Unity.
        this.logger.warn("[unityBridge] event listener threw", error);
      }
    }
    return true;
  }

  private applyStoreEffects(event: UnityEvent): void {
    const store = useStore.getState();
    const text = MESSAGES[store.language];
    switch (event.event) {
      case "ON_STORE_READY":
        store.setUnity({ status: "ready", progress: 1, error: null });
        break;
      case "ON_PLAYER_MOVED":
        store.setPlayer({
          aisle: event.payload.current_aisle,
          gazeProductId: event.payload.gaze_target_product_id,
        });
        store.setPlayerPosition(event.payload.position);
        break;
      case "ON_PRODUCT_INSPECT_CLICKED":
        store.openInspector(event.payload.product_id);
        break;
      case "ON_WAYPOINT_ARRIVED":
        break;
      case "ON_NAVIGATION_FAILED":
        if (event.payload.reason !== "CANCELLED") {
          store.notify(text.unreachable, "warning");
        }
        break;
      case "ON_FPS_DROP_DETECTED":
        if (store.performanceMode !== "low") {
          store.setPerformanceMode("low");
          store.notify(text.lowQuality, "info");
        }
        break;
      case "ON_CHECKOUT_COUNTER_ENTERED":
        store.openCheckout();
        break;
    }
  }
}

/** The app-wide bridge. */
export const unityBridge = new UnityBridge();
