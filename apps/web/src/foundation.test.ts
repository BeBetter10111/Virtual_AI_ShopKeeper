import type {
  CartSummary,
  Order,
  SessionResponse,
  StoreLayout,
  UnityCommand,
  UnityEventName,
} from "@contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BRIDGE_METHOD,
  BRIDGE_OBJECT_NAME,
  UnityBridge,
  parseEvent,
  validateCommand,
} from "./bridge/unityBridge";
import { formatPrice, getText } from "./i18n";
import {
  ApiClient,
  ApiClientError,
  MAX_UPLOAD_BYTES,
  describeError,
  notifyApiError,
} from "./services/apiClient";
import {
  selectCartItemCount,
  selectIsAuthenticated,
  selectNeedsFallback,
  selectUnreadCount,
  useStore,
} from "./store/useStore";
import { cartChanges } from "./utils/cartChanges";
import { matchesQuery, sortProducts } from "./utils/catalog";
import { defaultPreferences, parsePreferences, serializePreferences } from "./utils/preferences";
import { productColor, productKind } from "./utils/productLook";

// --- Fixtures ----------------------------------------------------------------------

const layout: StoreLayout = {
  shelves: [
    {
      waypoint_id: "WP_AISLE_01_SHIRTS",
      aisle_code: "A1",
      position: { x: 12.5, y: 0, z: -4.2 },
      products: [
        {
          product_id: "prod_001",
          unity_prefab_id: "Pref_BlueOxfordShirt",
          glb_model_url: null,
          name: "Blue Oxford Shirt",
          base_price: 450000,
        },
      ],
    },
  ],
  checkout_waypoint_id: "WP_CHECKOUT",
};

function makeCart(version: number, cartId = "cart-1", count = 0): CartSummary {
  return {
    cart_id: cartId,
    version,
    items: [],
    item_count: count,
    total_amount: count * 450000,
  };
}

const session: SessionResponse = {
  access_token: "tok-123",
  session_id: "sess-1",
  user_id: "user-1",
  expires_in: 3600,
  email_verified: false,
};

const order: Order = {
  order_id: "ord_0001",
  status: "CONFIRMED",
  total_amount: 450000,
  items: [
    {
      product_id: "prod_001",
      variant_id: "var_001_M",
      name: "Blue Oxford Shirt",
      size: "M",
      quantity: 1,
      unit_price: 450000,
    },
  ],
};

beforeEach(() => {
  useStore.getState().reset();
});

// =====================================================================================
// Store
// =====================================================================================

describe("store", () => {
  it("starts empty and anonymous", () => {
    const state = useStore.getState();
    expect(selectIsAuthenticated(state)).toBe(false);
    expect(state.cart).toBeNull();
    expect(state.performanceMode).toBe("normal");
    expect(state.connectionStatus).toBe("idle");
    expect(state.devicePermissions).toEqual({ microphone: "unknown", camera: "unknown" });
    expect(state.accessibilityMode).toBe(false);
  });

  it("keeps the session in memory and clears it with the cart", () => {
    const before = Date.now();
    useStore.getState().setSession(session, true);
    useStore.getState().setCart(makeCart(1));
    const { session: stored } = useStore.getState();
    expect(stored.status).toBe("authenticated");
    expect(stored.accessToken).toBe("tok-123");
    expect(stored.isGuest).toBe(true);
    expect(stored.expiresAt).toBeGreaterThan(before + 3_599_000);

    useStore.getState().clearSession();
    expect(useStore.getState().session.accessToken).toBeNull();
    expect(useStore.getState().cart).toBeNull();
  });

  it("ignores an older version of the same cart but accepts a new cart", () => {
    const { setCart } = useStore.getState();
    setCart(makeCart(5, "cart-1", 2));
    setCart(makeCart(4, "cart-1", 1)); // late, stale
    expect(useStore.getState().cart?.version).toBe(5);
    setCart(makeCart(6, "cart-1", 3));
    expect(useStore.getState().cart?.version).toBe(6);
    setCart(makeCart(0, "cart-2", 0)); // a new cart after checkout starts at 0
    expect(useStore.getState().cart?.cart_id).toBe("cart-2");
    expect(selectCartItemCount(useStore.getState())).toBe(0);
  });

  it("shows interim subtitles and keeps only final lines in the history", () => {
    const { showSubtitle } = useStore.getState();
    showSubtitle({ speaker: "user", text: "tìm áo", isFinal: false });
    expect(useStore.getState().subtitle?.text).toBe("tìm áo");
    expect(useStore.getState().subtitleHistory).toHaveLength(0);
    showSubtitle({ speaker: "user", text: "tìm áo xanh", isFinal: true });
    expect(useStore.getState().subtitleHistory).toHaveLength(1);
  });

  it("caps the subtitle history", () => {
    for (let i = 0; i < 40; i++) {
      useStore.getState().showSubtitle({ speaker: "user", text: `line ${i}`, isFinal: true });
    }
    const history = useStore.getState().subtitleHistory;
    expect(history).toHaveLength(30);
    expect(history[29]?.text).toBe("line 39");
  });

  it("joins the agent's chunks into one subtitle per response", () => {
    const { appendAgentSubtitle } = useStore.getState();
    appendAgentSubtitle("resp_0001", "Xin chào.", false);
    appendAgentSubtitle("resp_0001", "Bạn cần gì ạ?", false);
    expect(useStore.getState().subtitle?.text).toBe("Xin chào. Bạn cần gì ạ?");
    appendAgentSubtitle("resp_0001", "", true);
    expect(useStore.getState().subtitleHistory).toHaveLength(1);
    expect(useStore.getState().subtitleHistory[0]?.text).toBe("Xin chào. Bạn cần gì ạ?");

    appendAgentSubtitle("resp_0002", "Câu mới.", false);
    expect(useStore.getState().subtitle?.text).toBe("Câu mới.");
    expect(useStore.getState().subtitle?.responseId).toBe("resp_0002");
  });

  it("limits toasts to five and removes dismissed ones", () => {
    const { notify } = useStore.getState();
    const ids = [1, 2, 3, 4, 5, 6, 7].map((n) => notify(`message ${n}`, "info"));
    expect(useStore.getState().toasts).toHaveLength(5);
    expect(useStore.getState().toasts[0]?.message).toBe("message 3");
    useStore.getState().dismissToast(ids[6] ?? -1);
    expect(useStore.getState().toasts).toHaveLength(4);
  });

  it("publishes player changes only when the aisle or the gaze really changes", () => {
    const listener = vi.fn();
    const unsubscribe = useStore.subscribe(listener);
    const { setPlayer } = useStore.getState();
    setPlayer({ aisle: "A1", gazeProductId: null });
    setPlayer({ aisle: "A1", gazeProductId: null });
    setPlayer({ aisle: "A1", gazeProductId: null });
    setPlayer({ aisle: "A1", gazeProductId: "prod_001" });
    unsubscribe();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("asks for the text/upload fallback when a device is blocked or missing", () => {
    const { setDevicePermission } = useStore.getState();
    expect(selectNeedsFallback(useStore.getState())).toBe(false);
    setDevicePermission("microphone", "granted");
    setDevicePermission("camera", "granted");
    expect(selectNeedsFallback(useStore.getState())).toBe(false);
    setDevicePermission("camera", "denied");
    expect(selectNeedsFallback(useStore.getState())).toBe(true);
    setDevicePermission("camera", "unavailable");
    expect(selectNeedsFallback(useStore.getState())).toBe(true);
    setDevicePermission("camera", "granted");
    setDevicePermission("microphone", "denied");
    expect(selectNeedsFallback(useStore.getState())).toBe(true);
  });

  it("opens and closes the inspector and the checkout independently", () => {
    const state = useStore.getState();
    state.openInspector("prod_002");
    state.openCheckout();
    expect(useStore.getState().ui).toEqual({ inspectorProductId: "prod_002", checkoutOpen: true, panel: null });
    useStore.getState().closeInspector();
    expect(useStore.getState().ui).toEqual({ inspectorProductId: null, checkoutOpen: true, panel: null });
    useStore.getState().closeCheckout();
    expect(useStore.getState().ui.checkoutOpen).toBe(false);
  });

  it("resets everything", () => {
    const state = useStore.getState();
    state.setSession(session, false);
    state.setPerformanceMode("low");
    state.setAccessibilityMode(true);
    state.setLanguage("en");
    state.reset();
    const after = useStore.getState();
    expect(after.session.status).toBe("anonymous");
    expect(after.performanceMode).toBe("normal");
    expect(after.accessibilityMode).toBe(false);
    expect(after.language).toBe("vi");
  });

  it("never touches browser storage", () => {
    const names = ["localStorage", "sessionStorage"] as const;
    const saved = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    for (const name of names) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          throw new Error(`${name} was used`);
        },
      });
    }
    try {
      const state = useStore.getState();
      state.setSession(session, true);
      state.setCart(makeCart(1));
      state.showSubtitle({ speaker: "user", text: "hi", isFinal: true });
      state.notify("hello");
      state.setAccessibilityMode(true);
      state.reset();
    } finally {
      names.forEach((name, index) => {
        const descriptor = saved[index];
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete (globalThis as Record<string, unknown>)[name];
      });
    }
  });
});

// =====================================================================================
// Unity bridge
// =====================================================================================

function makeBridge() {
  const logger = { warn: vi.fn() };
  const unity = { SendMessage: vi.fn() };
  const bridge = new UnityBridge(logger);
  bridge.attach(unity);
  return { bridge, logger, unity };
}

const VALID_COMMANDS: UnityCommand[] = [
  { action: "INIT_STORE_LAYOUT", payload: layout },
  { action: "NAVIGATE_TO_WAYPOINT", payload: { waypoint_id: "WP_AISLE_01_SHIRTS" } },
  {
    action: "NAVIGATE_TO_WAYPOINT",
    payload: { waypoint_id: "WP_AISLE_01_SHIRTS", stop_distance_m: 2.5 },
  },
  { action: "CANCEL_NAVIGATION", payload: {} },
  { action: "HIGHLIGHT_PRODUCTS", payload: { product_ids: [] } },
  { action: "HIGHLIGHT_PRODUCTS", payload: { product_ids: ["prod_001"], duration_ms: 8000 } },
  { action: "PLAY_AVATAR_ANIMATION", payload: { animation: "GESTURE_GUIDE" } },
  {
    action: "FEED_VISEME_DATA",
    payload: {
      response_id: "resp_0001",
      chunk_seq: 0,
      playback_latency_ms: 35.5,
      visemes: [
        { time_ms: 0, viseme: "sil" },
        { time_ms: 120, viseme: "aa" },
      ],
    },
  },
  { action: "STOP_SPEAKING", payload: { response_id: "resp_0001" } },
  { action: "SET_GRAPHICS_QUALITY", payload: { level: "Low" } },
  { action: "UPDATE_CART_BADGE", payload: { item_count: 2, total_amount: 900000 } },
];

const INVALID_COMMANDS: [string, unknown][] = [
  ["not an object", "NAVIGATE_TO_WAYPOINT"],
  ["null", null],
  ["unknown action", { action: "TELEPORT", payload: {} }],
  ["inherited property as action", { action: "constructor", payload: {} }],
  ["missing payload", { action: "CANCEL_NAVIGATION" }],
  ["extra top-level field", { action: "CANCEL_NAVIGATION", payload: {}, extra: 1 }],
  ["extra payload field", { action: "CANCEL_NAVIGATION", payload: { now: true } }],
  [
    "legacy field name",
    { action: "NAVIGATE_TO_WAYPOINT", payload: { navigate_waypoint_id: "WP_X" } },
  ],
  ["bad waypoint id", { action: "NAVIGATE_TO_WAYPOINT", payload: { waypoint_id: "shirts" } }],
  [
    "negative stop distance",
    { action: "NAVIGATE_TO_WAYPOINT", payload: { waypoint_id: "WP_A", stop_distance_m: -1 } },
  ],
  ["bad product id", { action: "HIGHLIGHT_PRODUCTS", payload: { product_ids: ["001"] } }],
  [
    "fractional duration",
    { action: "HIGHLIGHT_PRODUCTS", payload: { product_ids: [], duration_ms: 1.5 } },
  ],
  ["unknown animation", { action: "PLAY_AVATAR_ANIMATION", payload: { animation: "DANCE" } }],
  [
    "unknown viseme",
    {
      action: "FEED_VISEME_DATA",
      payload: {
        response_id: "r",
        chunk_seq: 0,
        playback_latency_ms: 0,
        visemes: [{ time_ms: 0, viseme: "zz" }],
      },
    },
  ],
  [
    "string where a number belongs",
    { action: "UPDATE_CART_BADGE", payload: { item_count: "2", total_amount: 0 } },
  ],
  [
    "NaN",
    { action: "UPDATE_CART_BADGE", payload: { item_count: Number.NaN, total_amount: 0 } },
  ],
  ["unknown quality", { action: "SET_GRAPHICS_QUALITY", payload: { level: "Ultra" } }],
  [
    "bad shelf in the layout",
    {
      action: "INIT_STORE_LAYOUT",
      payload: { shelves: [{ waypoint_id: "WP_A" }], checkout_waypoint_id: "WP_CHECKOUT" },
    },
  ],
];

describe("unity bridge: commands", () => {
  for (const command of VALID_COMMANDS) {
    it(`sends ${command.action}`, () => {
      const { bridge, unity, logger } = makeBridge();
      expect(validateCommand(command)).toBeNull();
      expect(bridge.send(command)).toBe("sent");
      expect(unity.SendMessage).toHaveBeenCalledTimes(1);
      const [objectName, method, json] = unity.SendMessage.mock.calls[0] ?? [];
      expect(objectName).toBe(BRIDGE_OBJECT_NAME);
      expect(method).toBe(BRIDGE_METHOD);
      expect(JSON.parse(String(json))).toEqual(command);
      expect(logger.warn).toHaveBeenCalledTimes(0);
    });
  }

  for (const [label, command] of INVALID_COMMANDS) {
    it(`rejects and logs: ${label}`, () => {
      const { bridge, unity, logger } = makeBridge();
      expect(validateCommand(command)).not.toBeNull();
      expect(bridge.sendUntrusted(command)).toBe("rejected");
      expect(unity.SendMessage).toHaveBeenCalledTimes(0);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });
  }

  it("does not send while Unity is not loaded", () => {
    const logger = { warn: vi.fn() };
    const bridge = new UnityBridge(logger);
    expect(bridge.isAttached).toBe(false);
    expect(bridge.cancelNavigation()).toBe("unavailable");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("reports a failing SendMessage instead of throwing", () => {
    const { bridge, unity, logger } = makeBridge();
    unity.SendMessage.mockImplementation(() => {
      throw new Error("instance destroyed");
    });
    expect(bridge.stopSpeaking("resp_0001")).toBe("unavailable");
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("builds valid commands with the helper methods", () => {
    const { bridge, unity } = makeBridge();
    const results = [
      bridge.initStoreLayout(layout),
      bridge.navigateToWaypoint("WP_AISLE_01_SHIRTS"),
      bridge.navigateToWaypoint("WP_AISLE_01_SHIRTS", 2),
      bridge.cancelNavigation(),
      bridge.highlightProducts(["prod_001"]),
      bridge.highlightProducts(["prod_001"], 5000),
      bridge.playAnimation("WAVE"),
      bridge.feedVisemes("resp_0001", 1, 20, [{ time_ms: 0, viseme: "sil" }]),
      bridge.stopSpeaking("resp_0001"),
      bridge.setGraphicsQuality("Medium"),
      bridge.updateCartBadge(3, 1350000),
    ];
    expect(results.every((r) => r === "sent")).toBe(true);
    expect(unity.SendMessage).toHaveBeenCalledTimes(11);
    // Optional fields that were not given are not sent at all.
    const first = JSON.parse(String(unity.SendMessage.mock.calls[1]?.[2])) as UnityCommand;
    expect(first).toEqual({
      action: "NAVIGATE_TO_WAYPOINT",
      payload: { waypoint_id: "WP_AISLE_01_SHIRTS" },
    });
  });

  it("sends a batch from the server in order and skips invalid ones", () => {
    const { bridge, unity, logger } = makeBridge();
    const sent = bridge.sendAll([
      { action: "PLAY_AVATAR_ANIMATION", payload: { animation: "GESTURE_GUIDE" } },
      { action: "TELEPORT", payload: {} },
      { action: "NAVIGATE_TO_WAYPOINT", payload: { waypoint_id: "WP_AISLE_01_SHIRTS" } },
    ]);
    expect(sent).toBe(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const actions = unity.SendMessage.mock.calls.map(
      (call) => (JSON.parse(String(call[2])) as UnityCommand).action,
    );
    expect(actions).toEqual(["PLAY_AVATAR_ANIMATION", "NAVIGATE_TO_WAYPOINT"]);
  });
});

const VALID_EVENTS: [UnityEventName, unknown][] = [
  ["ON_STORE_READY", {}],
  [
    "ON_PLAYER_MOVED",
    {
      position: { x: 1, y: 0, z: 2 },
      yaw: 90,
      pitch: -5,
      current_aisle: "A1",
      gaze_target_product_id: "prod_001",
    },
  ],
  ["ON_PRODUCT_INSPECT_CLICKED", { product_id: "prod_001" }],
  ["ON_WAYPOINT_ARRIVED", { waypoint_id: "WP_AISLE_01_SHIRTS" }],
  ["ON_NAVIGATION_FAILED", { waypoint_id: "WP_AISLE_01_SHIRTS", reason: "UNREACHABLE" }],
  ["ON_FPS_DROP_DETECTED", { fps: 18.5, duration_ms: 3000, applied_quality: "Low" }],
  ["ON_CHECKOUT_COUNTER_ENTERED", {}],
];

const INVALID_EVENTS: [string, unknown, unknown][] = [
  ["unknown event", "ON_EXPLODED", {}],
  ["inherited property as event name", "constructor", {}],
  ["prototype pollution attempt", "__proto__", {}],
  ["non-string name", 42, {}],
  ["payload not JSON", "ON_STORE_READY", "{not json"],
  ["payload is an array", "ON_STORE_READY", "[]"],
  ["extra field", "ON_STORE_READY", { surprise: true }],
  ["bad product id", "ON_PRODUCT_INSPECT_CLICKED", { product_id: "001" }],
  ["missing field", "ON_WAYPOINT_ARRIVED", {}],
  ["bad failure reason", "ON_NAVIGATION_FAILED", { waypoint_id: "WP_A", reason: "BORED" }],
  [
    "negative fps",
    "ON_FPS_DROP_DETECTED",
    { fps: -1, duration_ms: 10, applied_quality: "Low" },
  ],
  [
    "bad quality",
    "ON_FPS_DROP_DETECTED",
    { fps: 20, duration_ms: 10, applied_quality: "Ultra" },
  ],
  [
    "player position as text",
    "ON_PLAYER_MOVED",
    { position: "here", yaw: 0, pitch: 0, current_aisle: null, gaze_target_product_id: null },
  ],
];

describe("unity bridge: events", () => {
  for (const [name, payload] of VALID_EVENTS) {
    it(`accepts ${name}`, () => {
      const { bridge, logger } = makeBridge();
      const received = vi.fn();
      bridge.on(name, received);
      expect(bridge.handleEvent(name, JSON.stringify(payload))).toBe(true);
      expect(received).toHaveBeenCalledTimes(1);
      expect(received).toHaveBeenCalledWith(payload);
      expect(logger.warn).toHaveBeenCalledTimes(0);
    });
  }

  for (const [label, name, payload] of INVALID_EVENTS) {
    it(`drops and logs: ${label}`, () => {
      const { bridge, logger } = makeBridge();
      const received = vi.fn();
      bridge.on("ON_STORE_READY", received);
      const before = JSON.stringify(useStore.getState().ui);
      const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
      expect(bridge.handleEvent(name, raw)).toBe(false);
      expect(received).toHaveBeenCalledTimes(0);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(useStore.getState().ui)).toBe(before);
    });
  }

  it("treats an empty payload string as an empty object", () => {
    const { bridge } = makeBridge();
    expect(bridge.handleEvent("ON_STORE_READY", "")).toBe(true);
  });

  it("also accepts an already-parsed payload object", () => {
    const { bridge } = makeBridge();
    expect(bridge.handleEvent("ON_WAYPOINT_ARRIVED", { waypoint_id: "WP_A" })).toBe(true);
  });

  it("reads Unity's empty strings as null for the nullable player fields", () => {
    const result = parseEvent(
      "ON_PLAYER_MOVED",
      JSON.stringify({
        position: { x: 0, y: 0, z: 0 },
        yaw: 0,
        pitch: 0,
        current_aisle: "",
        gaze_target_product_id: "",
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok && result.event.event === "ON_PLAYER_MOVED") {
      expect(result.event.payload.current_aisle).toBeNull();
      expect(result.event.payload.gaze_target_product_id).toBeNull();
    }
  });

  it("marks the store ready when Unity says so", () => {
    const { bridge } = makeBridge();
    useStore.getState().setUnity({ status: "loading", progress: 0.7 });
    bridge.handleEvent("ON_STORE_READY", "{}");
    expect(useStore.getState().unity).toEqual({ status: "ready", progress: 1, error: null });
  });

  it("tracks the aisle and the product under the crosshair", () => {
    const { bridge } = makeBridge();
    bridge.handleEvent(
      "ON_PLAYER_MOVED",
      JSON.stringify({
        position: { x: 1, y: 0, z: 1 },
        yaw: 0,
        pitch: 0,
        current_aisle: "A2",
        gaze_target_product_id: "prod_005",
      }),
    );
    expect(useStore.getState().player).toEqual({ aisle: "A2", gazeProductId: "prod_005" });
  });

  it("opens the inspector and the checkout from Unity's events", () => {
    const { bridge } = makeBridge();
    bridge.handleEvent("ON_PRODUCT_INSPECT_CLICKED", '{"product_id":"prod_003"}');
    bridge.handleEvent("ON_CHECKOUT_COUNTER_ENTERED", "{}");
    expect(useStore.getState().ui).toEqual({ inspectorProductId: "prod_003", checkoutOpen: true, panel: null });
  });

  it("switches to low performance mode once and tells the shopper once", () => {
    const { bridge } = makeBridge();
    const drop = JSON.stringify({ fps: 12, duration_ms: 3000, applied_quality: "Low" });
    bridge.handleEvent("ON_FPS_DROP_DETECTED", drop);
    bridge.handleEvent("ON_FPS_DROP_DETECTED", drop);
    expect(useStore.getState().performanceMode).toBe("low");
    expect(useStore.getState().toasts).toHaveLength(1);
  });

  it("warns about unreachable spots but not about a cancelled walk", () => {
    const { bridge } = makeBridge();
    const failed = (reason: string): string =>
      JSON.stringify({ waypoint_id: "WP_AISLE_01_SHIRTS", reason });
    bridge.handleEvent("ON_NAVIGATION_FAILED", failed("CANCELLED"));
    expect(useStore.getState().toasts).toHaveLength(0);
    bridge.handleEvent("ON_NAVIGATION_FAILED", failed("UNREACHABLE"));
    expect(useStore.getState().toasts).toHaveLength(1);
    expect(useStore.getState().toasts[0]?.level).toBe("warning");
  });

  it("unsubscribes, and a throwing listener does not stop the others", () => {
    const { bridge, logger } = makeBridge();
    const first = vi.fn();
    const second = vi.fn();
    bridge.on("ON_STORE_READY", () => {
      throw new Error("bug in a listener");
    });
    const off = bridge.on("ON_STORE_READY", first);
    bridge.on("ON_STORE_READY", second);

    expect(bridge.handleEvent("ON_STORE_READY", "{}")).toBe(true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);

    off();
    bridge.handleEvent("ON_STORE_READY", "{}");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("receives events through window.onUnityEvent and releases the hook", () => {
    const { bridge } = makeBridge();
    const host = globalThis as unknown as {
      onUnityEvent?: (name: string, payload: string) => void;
    };
    bridge.install();
    expect(typeof host.onUnityEvent).toBe("function");
    host.onUnityEvent?.("ON_CHECKOUT_COUNTER_ENTERED", "{}");
    expect(useStore.getState().ui.checkoutOpen).toBe(true);

    bridge.dispose();
    expect(host.onUnityEvent).toBeUndefined();
    expect(bridge.isAttached).toBe(false);
  });

  it("does not remove a hook that belongs to someone else", () => {
    const { bridge } = makeBridge();
    const host = globalThis as unknown as { onUnityEvent?: unknown };
    bridge.install();
    const other = (): void => undefined;
    host.onUnityEvent = other;
    bridge.uninstall();
    expect(host.onUnityEvent).toBe(other);
    delete host.onUnityEvent;
  });
});

// =====================================================================================
// API client
// =====================================================================================

interface RecordedCall {
  url: string;
  method: string;
  headers: Headers;
  body: BodyInit | null | undefined;
}

function fakeFetch() {
  const calls: RecordedCall[] = [];
  const queue: ((signal: AbortSignal | null | undefined) => Promise<Response>)[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body,
    });
    const next = queue.shift();
    if (!next) throw new Error(`unexpected request to ${String(input)}`);
    return next(init?.signal);
  }) as typeof fetch;
  return {
    impl,
    calls,
    reply(status: number, body: unknown) {
      queue.push(() =>
        Promise.resolve(
          new Response(JSON.stringify(body), {
            status,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      );
    },
    replyText(status: number, text: string) {
      queue.push(() => Promise.resolve(new Response(text, { status })));
    },
    fail() {
      queue.push(() => Promise.reject(new TypeError("network down")));
    },
    hang() {
      queue.push(
        (signal) =>
          new Promise<Response>((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(new DOMException("aborted")));
          }),
      );
    },
  };
}

function apiError(code: string, message: string, details?: Record<string, unknown>) {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

function makeClient(timeoutMs?: number) {
  const fake = fakeFetch();
  const client = new ApiClient({ baseUrl: "/api/v1/", fetchImpl: fake.impl, timeoutMs });
  return { fake, client };
}

function signedIn(): void {
  useStore.getState().setSession(session, true);
}

describe("api client: sessions and catalogue", () => {
  it("creates a guest session without a token and stores the result", async () => {
    const { fake, client } = makeClient();
    fake.reply(200, session);
    const result = await client.createSession({ mode: "guest", accessibility_mode: true });

    expect(result.access_token).toBe("tok-123");
    const [call] = fake.calls;
    expect(call?.url).toBe("/api/v1/auth/session"); // the trailing slash was trimmed
    expect(call?.method).toBe("POST");
    expect(call?.headers.get("Authorization")).toBeNull();
    expect(JSON.parse(String(call?.body))).toEqual({ mode: "guest", accessibility_mode: true });
    expect(useStore.getState().session.accessToken).toBe("tok-123");
    expect(useStore.getState().session.isGuest).toBe(true);
  });

  it("registers a user, sending the accessibility choice", async () => {
    const { fake, client } = makeClient();
    useStore.getState().setAccessibilityMode(true);
    fake.reply(200, session);
    await client.register("a@b.co", "longenough");
    expect(JSON.parse(String(fake.calls[0]?.body))).toEqual({
      email: "a@b.co",
      password: "longenough",
      accessibility_mode: true,
    });
    expect(useStore.getState().session.isGuest).toBe(false);
  });

  it("does not sign the user out when a login is refused", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(401, apiError("UNAUTHORIZED", "Invalid email or password."));
    await expect(
      client.createSession({ mode: "login", email: "a@b.co", password: "wrongwrong" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED", status: 401 });
    expect(useStore.getState().session.status).toBe("authenticated");
  });

  it("sends the Bearer token and stores the layout", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(200, layout);
    await client.getStoreLayout();
    expect(fake.calls[0]?.headers.get("Authorization")).toBe("Bearer tok-123");
    expect(useStore.getState().layout?.checkout_waypoint_id).toBe("WP_CHECKOUT");
  });

  it("encodes ids placed in a path", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(404, apiError("NOT_FOUND", "Product not found."));
    await expect(client.getProduct("prod 1/../x")).rejects.toBeInstanceOf(ApiClientError);
    expect(fake.calls[0]?.url).toBe("/api/v1/products/prod%201%2F..%2Fx");
  });

  it("signs the user out when the server says the token is no longer valid", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(2));
    fake.reply(401, apiError("UNAUTHORIZED", "expired"));
    await expect(client.getCart()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(useStore.getState().session.status).toBe("anonymous");
    expect(useStore.getState().cart).toBeNull();
  });
});

describe("api client: failures", () => {
  it("reports an unreachable server as NETWORK", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.fail();
    await expect(client.getCart()).rejects.toMatchObject({ code: "NETWORK", status: 0 });
  });

  it("reports a slow server as TIMEOUT", async () => {
    const { fake, client } = makeClient(20);
    signedIn();
    fake.hang();
    await expect(client.getCart()).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("copes with an error page that is not JSON", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.replyText(502, "<html>Bad gateway</html>");
    await expect(client.getCart()).rejects.toMatchObject({ code: "UNKNOWN", status: 502 });
  });

  it("refuses a success response with the wrong shape", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(200, { hello: "world" });
    await expect(client.getCart()).rejects.toMatchObject({ code: "UNKNOWN" });
    expect(useStore.getState().cart).toBeNull();
  });

  it("explains every error in both languages", () => {
    const codes = [
      "UNAUTHORIZED", "VALIDATION_ERROR", "NOT_FOUND", "STOCK_INSUFFICIENT",
      "VERSION_CONFLICT", "IMAGE_INVALID", "RATE_LIMITED", "NETWORK", "TIMEOUT", "UNKNOWN",
    ] as const;
    for (const code of codes) {
      const error = new ApiClientError(400, code, "technical detail", { available: 2 });
      const vietnamese = describeError(error, "vi");
      const english = describeError(error, "en");
      expect(vietnamese.length).toBeGreaterThan(10);
      expect(english.length).toBeGreaterThan(10);
      expect(vietnamese).not.toBe(english);
      expect(vietnamese).not.toContain("technical detail"); // never leak server wording
    }
    expect(describeError(new Error("boom"), "en")).toBe("Something went wrong. Please try again.");
  });

  it("says how many are left, or that the product is sold out", () => {
    const some = new ApiClientError(409, "STOCK_INSUFFICIENT", "x", { available: 2 });
    const none = new ApiClientError(409, "STOCK_INSUFFICIENT", "x", { available: 0 });
    const unknown = new ApiClientError(409, "STOCK_INSUFFICIENT", "x");
    expect(describeError(some, "vi")).toBe("Chỉ còn 2 sản phẩm trong kho.");
    expect(describeError(some, "en")).toBe("Only 2 left in stock.");
    expect(describeError(none, "en")).toBe("This product is sold out.");
    expect(describeError(unknown, "vi")).toBe("Sản phẩm này đã hết hàng.");
  });

  it("shows API errors to the shopper as a toast", () => {
    useStore.getState().setLanguage("en");
    notifyApiError(new ApiClientError(0, "NETWORK", "down"));
    const [toast] = useStore.getState().toasts;
    expect(toast?.level).toBe("error");
    expect(toast?.message).toBe("Cannot reach the server. Check your connection and try again.");
  });
});

describe("api client: cart", () => {
  it("sends the cart version as If-Match and replaces the stored cart", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(3));
    fake.reply(200, makeCart(4, "cart-1", 1));
    const cart = await client.addToCart("var_001_M", 2);

    const [call] = fake.calls;
    expect(call?.method).toBe("POST");
    expect(call?.headers.get("If-Match")).toBe("3");
    expect(JSON.parse(String(call?.body))).toEqual({ variant_id: "var_001_M", quantity: 2 });
    expect(cart.version).toBe(4);
    expect(useStore.getState().cart?.version).toBe(4);
    expect(selectCartItemCount(useStore.getState())).toBe(1);
  });

  it("sends no If-Match before the first cart is known", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(200, makeCart(1, "cart-1", 1));
    await client.addToCart("var_001_M");
    expect(fake.calls[0]?.headers.get("If-Match")).toBeNull();
  });

  it("changes a quantity and removes an item with the right requests", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(1));
    fake.reply(200, makeCart(2, "cart-1", 3));
    fake.reply(200, makeCart(3, "cart-1", 0));
    await client.setCartItemQuantity("var_001_M", 3);
    await client.removeFromCart("var_001_M");

    expect(fake.calls.map((c) => [c.method, c.url, c.headers.get("If-Match")])).toEqual([
      ["PATCH", "/api/v1/cart/items/var_001_M", "1"],
      ["DELETE", "/api/v1/cart/items/var_001_M", "2"],
    ]);
  });

  it("reloads the cart and retries once after a version conflict", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(3));
    fake.reply(409, apiError("VERSION_CONFLICT", "changed", { current_version: 5 }));
    fake.reply(200, makeCart(5, "cart-1", 1)); // GET /cart
    fake.reply(200, makeCart(6, "cart-1", 2)); // the retried add

    const cart = await client.addToCart("var_001_M");
    expect(cart.version).toBe(6);
    expect(fake.calls.map((c) => [c.method, c.url, c.headers.get("If-Match")])).toEqual([
      ["POST", "/api/v1/cart/items", "3"],
      ["GET", "/api/v1/cart", null],
      ["POST", "/api/v1/cart/items", "5"],
    ]);
    expect(useStore.getState().cart?.version).toBe(6);
  });

  it("gives up after a second conflict and explains it", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(3));
    fake.reply(409, apiError("VERSION_CONFLICT", "changed"));
    fake.reply(200, makeCart(5));
    fake.reply(409, apiError("VERSION_CONFLICT", "changed again"));

    const failure: unknown = await client.addToCart("var_001_M").catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiClientError);
    expect(describeError(failure, "vi")).toContain("Giỏ hàng vừa được cập nhật");
    expect(useStore.getState().cart?.version).toBe(5); // reloaded, not corrupted
  });

  it("reports missing stock without touching the cart", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(3, "cart-1", 1));
    fake.reply(409, apiError("STOCK_INSUFFICIENT", "Only 2 left.", { available: 2 }));

    const failure: unknown = await client.addToCart("var_001_M", 9).catch((e: unknown) => e);
    expect(failure).toMatchObject({ code: "STOCK_INSUFFICIENT", status: 409 });
    expect(describeError(failure, "vi")).toBe("Chỉ còn 2 sản phẩm trong kho.");
    expect(useStore.getState().cart?.version).toBe(3);
    expect(fake.calls).toHaveLength(1); // no retry for a stock problem
  });
});

describe("api client: checkout", () => {
  it("places the order, remembers it and loads the new empty cart", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(7, "cart-1", 1));
    fake.reply(201, order);
    fake.reply(200, makeCart(0, "cart-2", 0));

    const placed = await client.checkout({ full_name: "A", address: "B", phone: "C" });
    expect(placed.order_id).toBe("ord_0001");
    expect(JSON.parse(String(fake.calls[0]?.body))).toEqual({
      shipping_info: { full_name: "A", address: "B", phone: "C" },
      payment_method: "SIMULATED",
    });
    expect(fake.calls[0]?.headers.get("If-Match")).toBeNull();
    expect(useStore.getState().lastOrder?.order_id).toBe("ord_0001");
    expect(useStore.getState().cart?.cart_id).toBe("cart-2"); // version 0 < 7 is still accepted
  });

  it("keeps the order even if reloading the cart fails", async () => {
    const { fake, client } = makeClient();
    signedIn();
    useStore.getState().setCart(makeCart(7, "cart-1", 1));
    fake.reply(201, order);
    fake.fail();
    await client.checkout({ full_name: "A", address: "B", phone: "C" });
    expect(useStore.getState().lastOrder?.order_id).toBe("ord_0001");
    expect(useStore.getState().cart).toBeNull();
  });

  it("passes a stock problem at checkout on to the caller", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(
      409,
      apiError("STOCK_INSUFFICIENT", "Only 2 left.", { available: 2, variant_id: "var_001_XL" }),
    );
    await expect(
      client.checkout({ full_name: "A", address: "B", phone: "C" }),
    ).rejects.toMatchObject({ code: "STOCK_INSUFFICIENT" });
    expect(useStore.getState().lastOrder).toBeNull();
  });
});

describe("api client: visual search upload", () => {
  const png = (size = 1000, type = "image/png"): Blob =>
    new Blob([new Uint8Array(size)], { type });

  it("uploads the image as multipart without a hand-made content type", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(200, { matches: [], alternatives: [], is_in_domain: true });
    await client.visualSearch(png(), "  jacket  ");

    const [call] = fake.calls;
    expect(call?.url).toBe("/api/v1/products/visual-search");
    expect(call?.headers.get("Content-Type")).toBeNull(); // the browser adds the boundary
    expect(call?.headers.get("Authorization")).toBe("Bearer tok-123");
    const form = call?.body as FormData;
    expect(form.get("image")).toBeInstanceOf(Blob);
    expect(form.get("query_text")).toBe("jacket");
  });

  it("leaves out a blank query", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(200, { matches: [], alternatives: [], is_in_domain: false });
    await client.visualSearch(png(), "   ");
    expect((fake.calls[0]?.body as FormData).has("query_text")).toBe(false);
  });

  it("rejects bad images without calling the server", () => {
    const { fake, client } = makeClient();
    signedIn();
    const oversize = png(MAX_UPLOAD_BYTES + 1);
    const empty = png(0);
    const gif = png(100, "image/gif");
    for (const image of [oversize, empty, gif]) {
      expect(() => client.visualSearch(image)).toThrow();
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("accepts a file exactly at the size limit and any of the three formats", async () => {
    const { fake, client } = makeClient();
    signedIn();
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      fake.reply(200, { matches: [], alternatives: [], is_in_domain: true });
      await client.visualSearch(png(MAX_UPLOAD_BYTES, type));
    }
    expect(fake.calls).toHaveLength(3);
  });

  it("turns the server's IMAGE_INVALID into a friendly message", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(415, apiError("IMAGE_INVALID", "Not a decodable image."));
    const failure: unknown = await client.visualSearch(png()).catch((e: unknown) => e);
    expect(failure).toMatchObject({ code: "IMAGE_INVALID", status: 415 });
    expect(describeError(failure, "en")).toBe(
      "That image cannot be used. Choose a JPEG, PNG or WebP under 2 MB.",
    );
  });

  it("explains a rate limit", async () => {
    const { fake, client } = makeClient();
    signedIn();
    fake.reply(429, apiError("RATE_LIMITED", "Too many image searches."));
    const failure: unknown = await client.visualSearch(png()).catch((e: unknown) => e);
    expect(failure).toMatchObject({ code: "RATE_LIMITED", status: 429 });
  });
});

describe("interface text", () => {
  it("follows the selected language", () => {
    useStore.getState().setLanguage("en");
    expect(getText().addToCart).toBe("Add to cart");
    useStore.getState().setLanguage("vi");
    expect(getText().addToCart).toBe("Thêm vào giỏ");
  });

  it("offers the same number of suggested questions in both languages", () => {
    expect(getText("vi").suggestions).toHaveLength(getText("en").suggestions.length);
  });

  it("formats dong amounts without decimals", () => {
    expect(formatPrice(620000, "vi")).toMatch(/^620\.000\s₫$/);
    expect(formatPrice(620000, "en")).toBe("₫620,000");
  });
});

describe("product illustrations", () => {
  it("reads the kind from the shelf", () => {
    expect(productKind("WP_AISLE_01_SHIRTS")).toBe("shirt");
    expect(productKind("WP_AISLE_02_JACKETS")).toBe("jacket");
    expect(productKind("WP_AISLE_03_PANTS")).toBe("pants");
    expect(productKind("WP_AISLE_04_SHOES")).toBe("shoes");
    expect(productKind("WP_CHECKOUT")).toBeNull();
  });

  it("reads the color from the name, with a neutral default", () => {
    expect(productColor("Brick Red Cotton Shirt")).toBe("#a83232");
    expect(productColor("Red Flannel Shirt")).toBe("#b22222");
    expect(productColor("Denim Jacket")).not.toBe(productColor("Blue Oxford Shirt"));
    expect(productColor("Mystery Hat")).toBe("#7f6f5e");
  });
});

// =====================================================================================
// Settings, notices, favorites and catalog search
// =====================================================================================

describe("preferences", () => {
  it("survives a round trip", () => {
    const saved = { ...defaultPreferences(), theme: "dark" as const, language: "en" as const, favorites: ["prod_001"] };
    expect(parsePreferences(serializePreferences(saved))).toEqual(saved);
  });

  it("falls back to the defaults for missing or damaged data", () => {
    for (const raw of [null, "", "{", "[]", "7", '{"theme":"pink","language":3,"favorites":"x","popups":[]}']) {
      expect(parsePreferences(raw)).toEqual(defaultPreferences());
    }
    expect(parsePreferences('{"favorites":["a",1,"a",null]}').favorites).toEqual(["a"]);
  });

  it("never writes the session, cart or orders", () => {
    const state = useStore.getState();
    state.setSession(session, false, "Shopper@Example.com");
    state.setCart(makeCart(1));
    state.notify("private");
    const written = serializePreferences(useStore.getState());
    expect(Object.keys(JSON.parse(written) as object).sort()).toEqual(Object.keys(defaultPreferences()).sort());
    expect(written).not.toContain("tok-123");
    expect(written.toLowerCase()).not.toContain("shopper@example.com");
  });

  it("keeps settings and favorites when the shopper leaves the store", () => {
    const state = useStore.getState();
    state.setTheme("dark");
    state.setPopup("cart", false);
    state.toggleFavorite("prod_001");
    state.notify("gone after leaving");
    state.openPanel("account");
    state.clearSession();
    const after = useStore.getState();
    expect([after.theme, after.popups.cart, after.favorites]).toEqual(["dark", false, ["prod_001"]]);
    expect(after.notices).toEqual([]);
    expect(after.ui.panel).toBeNull();
    after.toggleFavorite("prod_001");
    expect(useStore.getState().favorites).toEqual([]);
  });
});

describe("notices", () => {
  it("records every message but skips the pop-up of a group that is off", () => {
    const state = useStore.getState();
    state.setPopup("cart", false);
    state.notify("quiet", "info", "cart");
    state.notify("order", "success", "orders");
    state.notify("problem", "error");
    expect(useStore.getState().toasts.map((toast) => toast.message)).toEqual(["order", "problem"]);
    expect(selectUnreadCount(useStore.getState())).toBe(3);
    state.markNoticesRead();
    expect(selectUnreadCount(useStore.getState())).toBe(0);
    state.clearNotices();
    expect(useStore.getState().notices).toEqual([]);
  });

  it("keeps the latest fifty", () => {
    for (let n = 0; n < 60; n++) useStore.getState().notify(`m${n}`);
    expect(useStore.getState().notices).toHaveLength(50);
    expect(useStore.getState().notices[0]?.message).toBe("m10");
  });
});

describe("cart changes", () => {
  const item = (id: string, quantity: number) => ({
    product_id: "prod_001", variant_id: id, name: "Shirt", size: "M", quantity, unit_price: 1,
  });
  const cart = (id: string, ...items: ReturnType<typeof item>[]) => ({
    cart_id: id, version: 1, items, item_count: items.length, total_amount: 0,
  });

  it("reports added, reduced and removed items", () => {
    const before = cart("c", item("var_a", 1), item("var_b", 3), item("var_c", 1), item("var_d", 1));
    const after = cart("c", item("var_a", 2), item("var_b", 1), item("var_d", 1), item("var_e", 1));
    expect(cartChanges(before, after).map((change) => [change.kind, change.item.variant_id])).toEqual([
      ["added", "var_a"], ["reduced", "var_b"], ["added", "var_e"], ["removed", "var_c"],
    ]);
  });

  it("ignores the first load and the new cart after checkout", () => {
    expect(cartChanges(null, cart("c", item("var_a", 1)))).toEqual([]);
    expect(cartChanges(cart("c", item("var_a", 1)), cart("d"))).toEqual([]);
  });
});

describe("catalog search", () => {
  it("ignores case, accents and word order", () => {
    expect(matchesQuery("Blue Oxford Shirt Áo sơ mi", "ao SO")).toBe(true);
    expect(matchesQuery("Blue Oxford Shirt", "shirt blue")).toBe(true);
    expect(matchesQuery("Blue Oxford Shirt", "jacket")).toBe(false);
    expect(matchesQuery("anything", "  ")).toBe(true);
    expect(matchesQuery("Đen", "den")).toBe(true);
  });

  it("sorts without changing the original list", () => {
    const list = [{ name: "B", base_price: 2 }, { name: "C", base_price: 1 }, { name: "A", base_price: 3 }];
    const names = (order: Parameters<typeof sortProducts>[1]) => sortProducts(list, order).map((p) => p.name).join("");
    expect([names("default"), names("price-asc"), names("price-desc"), names("name")]).toEqual(["BCA", "CBA", "ABC", "ABC"]);
  });
});

describe("account requests", () => {
  it("replaces the token after an upgrade and a password change", async () => {
    useStore.getState().setSession(session, true);
    const calls: [string, unknown, string | null][] = [];
    let token = 0;
    const client = new ApiClient({
      baseUrl: "/api/v1",
      fetchImpl: (url, init) => {
        calls.push([String(url), JSON.parse(String(init?.body)), new Headers(init?.headers).get("Authorization")]);
        return Promise.resolve(new Response(JSON.stringify({ ...session, access_token: `new-${++token}` })));
      },
    });
    await client.upgradeGuest("Me@Example.com", "longenough");
    expect(useStore.getState().session).toMatchObject({ accessToken: "new-1", isGuest: false, email: "me@example.com" });
    await client.changePassword("longenough", "even-longer");
    expect(useStore.getState().session).toMatchObject({ accessToken: "new-2", isGuest: false, email: "me@example.com" });
    expect(calls).toEqual([
      ["/api/v1/auth/upgrade", { email: "Me@Example.com", password: "longenough" }, "Bearer tok-123"],
      ["/api/v1/auth/password", { current_password: "longenough", new_password: "even-longer" }, "Bearer new-1"],
    ]);
  });

  it("verifies the email without replacing the token", async () => {
    useStore.getState().setSession(session, false, "me@example.com");
    const calls: [string, unknown][] = [];
    const client = new ApiClient({
      baseUrl: "/api/v1",
      fetchImpl: (url, init) => {
        calls.push([String(url), init?.body ? JSON.parse(String(init.body)) : null]);
        return Promise.resolve(new Response(null, { status: 204 }));
      },
    });
    await client.sendVerificationCode();
    expect(useStore.getState().session.emailVerified).toBe(false);
    await client.verifyEmail("012345");
    expect(useStore.getState().session).toMatchObject({ accessToken: "tok-123", emailVerified: true });
    expect(calls).toEqual([
      ["/api/v1/auth/email/send-code", null],
      ["/api/v1/auth/email/verify", { code: "012345" }],
    ]);
  });

  it("signs in after a password reset", async () => {
    useStore.getState().clearSession();
    const bodies: unknown[] = [];
    const replies = [
      new Response(null, { status: 204 }),
      new Response(JSON.stringify({ ...session, email_verified: true })),
    ];
    const client = new ApiClient({
      fetchImpl: (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return Promise.resolve(replies.shift()!);
      },
    });
    await client.forgotPassword("me@example.com");
    expect(useStore.getState().session.status).toBe("anonymous");
    await client.resetPassword("me@example.com", "012345", "even-longer");
    expect(useStore.getState().session).toMatchObject({ email: "me@example.com", isGuest: false, emailVerified: true });
    expect(bodies).toEqual([
      { email: "me@example.com" },
      { email: "me@example.com", code: "012345", new_password: "even-longer" },
    ]);
  });

  it("stays signed in when the current password is wrong", async () => {
    useStore.getState().setSession(session, false, "me@example.com");
    const body = { error: { code: "VALIDATION_ERROR", message: "x", details: { field: "current_password" } } };
    const client = new ApiClient({ fetchImpl: () => Promise.resolve(new Response(JSON.stringify(body), { status: 422 })) });
    await expect(client.changePassword("bad", "even-longer")).rejects.toMatchObject({ details: { field: "current_password" } });
    expect(useStore.getState().session.accessToken).toBe("tok-123");
  });
});
