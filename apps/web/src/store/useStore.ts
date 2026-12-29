import type {
  CartSummary,
  Order,
  ProductId,
  SessionResponse,
  StoreLayout,
  Vector3,
} from "@contracts";
import { create } from "zustand";
import { defaultPreferences, type NoticeGroup, type Preferences, type Theme } from "../utils/preferences";

// Nothing in this store is persisted (no localStorage / sessionStorage): the access
// token lives in memory only, and a page reload starts a new session. The display
// settings and favorites are saved separately, by store/persistPreferences.ts.

export type Language = "vi" | "en";
export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";
export type PerformanceMode = "normal" | "low";
/** "unavailable" = no such device, or it was unplugged. */
export type DeviceState = "unknown" | "granted" | "denied" | "unavailable";
export type Device = "microphone" | "camera";
export type UnityStatus = "idle" | "loading" | "ready" | "error";
export type ToastLevel = "info" | "success" | "warning" | "error";

export interface SessionState {
  status: "anonymous" | "authenticated";
  accessToken: string | null;
  sessionId: string | null;
  userId: string | null;
  /** Epoch milliseconds. */
  expiresAt: number | null;
  isGuest: boolean;
  /** Null for a guest. */
  email: string | null;
  emailVerified: boolean;
}

export interface SubtitleLine {
  id: number;
  speaker: "user" | "agent";
  text: string;
  isFinal: boolean;
  responseId?: string;
}

export interface Toast {
  id: number;
  level: ToastLevel;
  message: string;
}

/** One line in the notifications panel. */
export interface Notice extends Toast {
  /** Epoch milliseconds. */
  at: number;
  read: boolean;
}

/** The panels opened from the navigation. */
export type Panel = "favorites" | "orders" | "notifications" | "settings" | "account" | "more";

export interface UnityState {
  status: UnityStatus;
  /** 0 to 1, while loading. */
  progress: number;
  error: string | null;
}

export interface AssistantState {
  /** The response currently being played; used to drop late chunks after barge-in. */
  activeResponseId: string | null;
  speaking: boolean;
  thinking: boolean;
}

export interface PlayerState {
  aisle: string | null;
  gazeProductId: ProductId | null;
}

export interface UiState {
  inspectorProductId: ProductId | null;
  checkoutOpen: boolean;
  panel: Panel | null;
}

const SUBTITLE_HISTORY_LIMIT = 30;
const TOAST_LIMIT = 5;
const NOTICE_LIMIT = 50;

export interface StoreState extends Preferences {
  session: SessionState;
  cart: CartSummary | null;
  subtitle: SubtitleLine | null;
  subtitleHistory: SubtitleLine[];
  connectionStatus: ConnectionStatus;
  performanceMode: PerformanceMode;
  devicePermissions: Record<Device, DeviceState>;
  toasts: Toast[];
  /** Oldest first. */
  notices: Notice[];
  unity: UnityState;
  layout: StoreLayout | null;
  assistant: AssistantState;
  player: PlayerState;
  playerPosition: Vector3 | null;
  ui: UiState;
  lastOrder: Order | null;

  setSession: (session: SessionResponse, isGuest: boolean, email?: string) => void;
  markEmailVerified: () => void;
  clearSession: () => void;
  /** Ignores a cart that is older than the one already held (same cart, lower version). */
  setCart: (cart: CartSummary) => void;
  clearCart: () => void;
  showSubtitle: (line: Omit<SubtitleLine, "id">) => void;
  /** Adds the agent's text for one response; the lines of a response are joined. */
  appendAgentSubtitle: (responseId: string, text: string, isFinal: boolean) => void;
  clearSubtitle: () => void;
  setAccessibilityMode: (enabled: boolean) => void;
  setHighContrast: (enabled: boolean) => void;
  setLanguage: (language: Language) => void;
  setTheme: (theme: Theme) => void;
  setPopup: (group: NoticeGroup, enabled: boolean) => void;
  toggleFavorite: (productId: ProductId) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setPerformanceMode: (mode: PerformanceMode) => void;
  setDevicePermission: (device: Device, state: DeviceState) => void;
  /**
   * Records a notice and shows it as a pop-up. A group the shopper turned off is only
   * recorded; messages without a group, such as errors, always pop up.
   */
  notify: (message: string, level?: ToastLevel, group?: NoticeGroup) => number;
  markNoticesRead: () => void;
  clearNotices: () => void;
  dismissToast: (id: number) => void;
  setUnity: (patch: Partial<UnityState>) => void;
  setLayout: (layout: StoreLayout | null) => void;
  setAssistant: (patch: Partial<AssistantState>) => void;
  setPlayer: (player: PlayerState) => void;
  setPlayerPosition: (position: Vector3) => void;
  openInspector: (productId: ProductId) => void;
  closeInspector: () => void;
  openCheckout: () => void;
  closeCheckout: () => void;
  openPanel: (panel: Panel) => void;
  closePanel: () => void;
  setLastOrder: (order: Order | null) => void;
  reset: () => void;
}

type StateData = Omit<
  StoreState,
  | "setSession" | "markEmailVerified" | "clearSession" | "setCart" | "clearCart" | "showSubtitle"
  | "appendAgentSubtitle" | "clearSubtitle" | "setAccessibilityMode"
  | "setHighContrast" | "setLanguage" | "setConnectionStatus" | "setPerformanceMode"
  | "setDevicePermission" | "notify" | "dismissToast" | "setUnity" | "setLayout"
  | "setAssistant" | "setPlayer" | "setPlayerPosition" | "openInspector" | "closeInspector"
  | "openCheckout" | "closeCheckout" | "setLastOrder" | "reset"
  | "setTheme" | "setPopup" | "toggleFavorite" | "markNoticesRead" | "clearNotices"
  | "openPanel" | "closePanel"
>;

const anonymousSession: SessionState = {
  status: "anonymous",
  accessToken: null,
  sessionId: null,
  userId: null,
  expiresAt: null,
  isGuest: false,
  email: null,
  emailVerified: false,
};

function initialData(): StateData {
  return {
    ...defaultPreferences(),
    session: { ...anonymousSession },
    cart: null,
    subtitle: null,
    subtitleHistory: [],
    connectionStatus: "idle",
    performanceMode: "normal",
    devicePermissions: { microphone: "unknown", camera: "unknown" },
    toasts: [],
    notices: [],
    unity: { status: "idle", progress: 0, error: null },
    layout: null,
    assistant: { activeResponseId: null, speaking: false, thinking: false },
    player: { aisle: null, gazeProductId: null },
    playerPosition: null,
    ui: { inspectorProductId: null, checkoutOpen: false, panel: null },
    lastOrder: null,
  };
}

let nextId = 1;

export const useStore = create<StoreState>()((set, get) => ({
  ...initialData(),

  setSession: (session, isGuest, email) =>
    set({
      session: {
        status: "authenticated",
        accessToken: session.access_token,
        sessionId: session.session_id,
        userId: session.user_id,
        expiresAt: Date.now() + session.expires_in * 1000,
        isGuest,
        email: email?.trim().toLowerCase() ?? null,
        emailVerified: session.email_verified,
      },
    }),

  markEmailVerified: () => set((state) => ({ session: { ...state.session, emailVerified: true } })),

  clearSession: () => {
    const { language, theme, accessibilityMode, highContrast, popups, favorites } = get();
    set({ ...initialData(), language, theme, accessibilityMode, highContrast, popups, favorites });
  },

  setCart: (cart) => {
    const current = get().cart;
    if (current && current.cart_id === cart.cart_id && cart.version < current.version) {
      return;
    }
    set({ cart });
  },

  clearCart: () => set({ cart: null }),

  showSubtitle: (line) =>
    set((state) => {
      const entry: SubtitleLine = { ...line, id: nextId++ };
      const history = line.isFinal
        ? [...state.subtitleHistory, entry].slice(-SUBTITLE_HISTORY_LIMIT)
        : state.subtitleHistory;
      return { subtitle: entry, subtitleHistory: history };
    }),

  appendAgentSubtitle: (responseId, text, isFinal) =>
    set((state) => {
      const current = state.subtitle;
      const continuing =
        current !== null &&
        current.speaker === "agent" &&
        current.responseId === responseId &&
        !current.isFinal;
      const joined = continuing ? `${current.text} ${text}`.trim() : text.trim();
      const entry: SubtitleLine = {
        id: continuing ? current.id : nextId++,
        speaker: "agent",
        text: joined,
        isFinal,
        responseId,
      };
      let history = state.subtitleHistory;
      if (isFinal) {
        history = [...history.filter((h) => h.id !== entry.id), entry].slice(
          -SUBTITLE_HISTORY_LIMIT,
        );
      }
      return { subtitle: entry, subtitleHistory: history };
    }),

  clearSubtitle: () => set({ subtitle: null }),

  setAccessibilityMode: (enabled) => set({ accessibilityMode: enabled }),
  setHighContrast: (enabled) => set({ highContrast: enabled }),
  setLanguage: (language) => set({ language }),
  setTheme: (theme) => set({ theme }),
  setPopup: (group, enabled) => set((state) => ({ popups: { ...state.popups, [group]: enabled } })),
  toggleFavorite: (productId) =>
    set((state) => ({
      favorites: state.favorites.includes(productId)
        ? state.favorites.filter((id) => id !== productId)
        : [...state.favorites, productId],
    })),
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setPerformanceMode: (performanceMode) => set({ performanceMode }),

  setDevicePermission: (device, state) =>
    set((current) => ({
      devicePermissions: { ...current.devicePermissions, [device]: state },
    })),

  notify: (message, level = "info", group) => {
    const id = nextId++;
    const notice: Notice = { id, level, message, at: Date.now(), read: false };
    set((state) => ({
      notices: [...state.notices, notice].slice(-NOTICE_LIMIT),
      toasts: group && !state.popups[group]
        ? state.toasts
        : [...state.toasts, { id, level, message }].slice(-TOAST_LIMIT),
    }));
    return id;
  },

  markNoticesRead: () =>
    set((state) => state.notices.every((notice) => notice.read)
      ? state
      : { notices: state.notices.map((notice) => ({ ...notice, read: true })) }),
  clearNotices: () => set({ notices: [] }),

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

  setUnity: (patch) => set((state) => ({ unity: { ...state.unity, ...patch } })),
  setLayout: (layout) => set({ layout }),
  setAssistant: (patch) =>
    set((state) => ({ assistant: { ...state.assistant, ...patch } })),

  setPlayer: (player) => {
    const current = get().player;
    // The player moves several times a second; only publish real changes.
    if (
      current.aisle !== player.aisle ||
      current.gazeProductId !== player.gazeProductId
    ) {
      set({ player });
    }
  },
  setPlayerPosition: (position) => {
    const current = get().playerPosition;
    if (!current || current.x !== position.x || current.y !== position.y || current.z !== position.z) {
      set({ playerPosition: position });
    }
  },

  openInspector: (productId) =>
    set((state) => ({ ui: { ...state.ui, inspectorProductId: productId } })),
  closeInspector: () =>
    set((state) => ({ ui: { ...state.ui, inspectorProductId: null } })),
  openCheckout: () => set((state) => ({ ui: { ...state.ui, checkoutOpen: true } })),
  closeCheckout: () => set((state) => ({ ui: { ...state.ui, checkoutOpen: false } })),
  openPanel: (panel) => set((state) => ({ ui: { ...state.ui, panel } })),
  closePanel: () => set((state) => ({ ui: { ...state.ui, panel: null } })),
  setLastOrder: (lastOrder) => set({ lastOrder }),

  reset: () => set({ ...initialData() }),
}));

// --- Selectors -----------------------------------------------------------------

export const selectIsAuthenticated = (state: StoreState): boolean =>
  state.session.status === "authenticated";

export const selectCartItemCount = (state: StoreState): number =>
  state.cart?.item_count ?? 0;

export const selectUnreadCount = (state: StoreState): number =>
  state.notices.filter((notice) => !notice.read).length;

/** True when the voice/camera path is not usable and the text/upload fallback
 * should be offered. */
export const selectNeedsFallback = (state: StoreState): boolean => {
  const { microphone, camera } = state.devicePermissions;
  const blocked = (device: DeviceState): boolean =>
    device === "denied" || device === "unavailable";
  return blocked(microphone) || blocked(camera);
};
