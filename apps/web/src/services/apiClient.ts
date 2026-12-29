import type {
  ApiErrorCode,
  CartSummary,
  Order,
  OrderHistory,
  ProductDetail,
  SessionRequest,
  SessionResponse,
  ShippingInfo,
  StoreLayout,
  VisualSearchResponse,
} from "@contracts";
import { useStore, type Language } from "../store/useStore";

// REST client for /api/v1. The access token is read from the store (memory only).
// After every successful cart call the store's cart is replaced with the server's,
// so the UI never keeps a private copy.

const DEFAULT_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "/api/v1";
const REQUEST_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 30_000;

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"];

// --- Errors ----------------------------------------------------------------------

export type ApiErrorKind = ApiErrorCode | "NETWORK" | "TIMEOUT" | "UNKNOWN";

const SERVER_CODES: readonly ApiErrorCode[] = [
  "UNAUTHORIZED",
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "STOCK_INSUFFICIENT",
  "VERSION_CONFLICT",
  "IMAGE_INVALID",
  "RATE_LIMITED",
];

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorKind;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    status: number,
    code: ApiErrorKind,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const FRIENDLY = {
  vi: {
    UNAUTHORIZED: "Phiên làm việc đã hết hạn. Bạn vui lòng vào lại cửa hàng nhé.",
    VALIDATION_ERROR: "Thông tin chưa hợp lệ. Bạn kiểm tra lại giúp mình nhé.",
    NOT_FOUND: "Mình không tìm thấy mục này.",
    SOLD_OUT: "Sản phẩm này đã hết hàng.",
    VERSION_CONFLICT:
      "Giỏ hàng vừa được cập nhật ở nơi khác. Mình đã tải lại giỏ, bạn thử lại nhé.",
    IMAGE_INVALID: "Ảnh không dùng được. Hãy chọn ảnh JPEG, PNG hoặc WebP dưới 2 MB.",
    RATE_LIMITED: "Bạn thao tác hơi nhanh. Chờ một chút rồi thử lại nhé.",
    NETWORK: "Không kết nối được máy chủ. Bạn kiểm tra mạng rồi thử lại nhé.",
    TIMEOUT: "Máy chủ phản hồi chậm. Bạn thử lại sau nhé.",
    UNKNOWN: "Có lỗi xảy ra. Bạn thử lại giúp mình nhé.",
    stock: (available: number) => `Chỉ còn ${available} sản phẩm trong kho.`,
  },
  en: {
    UNAUTHORIZED: "Your session has expired. Please enter the store again.",
    VALIDATION_ERROR: "Some details are not valid. Please check and try again.",
    NOT_FOUND: "I could not find that.",
    SOLD_OUT: "This product is sold out.",
    VERSION_CONFLICT:
      "Your cart was just changed elsewhere. I reloaded it, please try again.",
    IMAGE_INVALID: "That image cannot be used. Choose a JPEG, PNG or WebP under 2 MB.",
    RATE_LIMITED: "You are going a little fast. Wait a moment and try again.",
    NETWORK: "Cannot reach the server. Check your connection and try again.",
    TIMEOUT: "The server is slow to respond. Please try again later.",
    UNKNOWN: "Something went wrong. Please try again.",
    stock: (available: number) => `Only ${available} left in stock.`,
  },
} as const;

/** The form field the server rejected, if it named one. */
export const failedField = (error: unknown): unknown =>
  error instanceof ApiClientError && error.code === "VALIDATION_ERROR" ? error.details?.field : undefined;

/** A message that is safe to show a shopper, in their language. */
export function describeError(
  error: unknown,
  language: Language = useStore.getState().language,
): string {
  const text = FRIENDLY[language];
  if (!(error instanceof ApiClientError)) return text.UNKNOWN;
  if (error.code === "STOCK_INSUFFICIENT") {
    const available = error.details?.available;
    if (typeof available === "number") {
      return available > 0 ? text.stock(available) : text.SOLD_OUT;
    }
    return text.SOLD_OUT;
  }
  return text[error.code];
}

/** Shows `describeError` as a toast. */
export function notifyApiError(error: unknown): void {
  const { language, notify } = useStore.getState();
  notify(describeError(error, language), "error");
}

// --- Response checks ---------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function unexpected(what: string): ApiClientError {
  return new ApiClientError(502, "UNKNOWN", `Unexpected ${what} from the server`);
}

function parseSession(json: unknown): SessionResponse {
  if (
    isRecord(json) &&
    typeof json.access_token === "string" &&
    typeof json.session_id === "string" &&
    typeof json.user_id === "string" &&
    typeof json.expires_in === "number" &&
    typeof json.email_verified === "boolean"
  ) {
    return json as unknown as SessionResponse;
  }
  throw unexpected("session response");
}

function parseCart(json: unknown): CartSummary {
  if (
    isRecord(json) &&
    typeof json.cart_id === "string" &&
    typeof json.version === "number" &&
    Array.isArray(json.items) &&
    typeof json.item_count === "number" &&
    typeof json.total_amount === "number"
  ) {
    return json as unknown as CartSummary;
  }
  throw unexpected("cart");
}

const parseNothing = (): void => undefined; // 204 No Content

function parseWithKeys<T>(what: string, keys: readonly string[]): (json: unknown) => T {
  return (json) => {
    if (isRecord(json) && keys.every((key) => key in json)) return json as T;
    throw unexpected(what);
  };
}

// --- Client ------------------------------------------------------------------------

interface RequestSpec<T> {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  parse: (json: unknown) => T;
  body?: unknown;
  form?: FormData;
  /** Sends the Bearer token and signs the user out on 401. Default true. */
  auth?: boolean;
  ifMatch?: number | null;
  timeoutMs?: number;
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Overrides the default timeouts (15 s, and 30 s for uploads). */
  timeoutMs?: number;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number | undefined;

  constructor(options: ApiClientOptions = {}) {
    this.timeoutMs = options.timeoutMs;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  }

  private async request<T>(spec: RequestSpec<T>): Promise<T> {
    const headers = new Headers({ Accept: "application/json" });
    const token = useStore.getState().session.accessToken;
    if (spec.auth !== false && token) headers.set("Authorization", `Bearer ${token}`);
    if (spec.ifMatch !== undefined && spec.ifMatch !== null) {
      headers.set("If-Match", String(spec.ifMatch));
    }
    let body: BodyInit | undefined;
    if (spec.form) {
      body = spec.form; // the browser sets the multipart boundary itself
    } else if (spec.body !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(spec.body);
    }

    const controller = new AbortController();
    const timeout = this.timeoutMs ?? spec.timeoutMs ?? REQUEST_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeout);
    let status = 0;
    let text = "";
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${spec.path}`, {
        method: spec.method,
        headers,
        body,
        signal: controller.signal,
      });
      status = response.status;
      text = await response.text();
    } catch {
      throw controller.signal.aborted
        ? new ApiClientError(0, "TIMEOUT", "The request timed out")
        : new ApiClientError(0, "NETWORK", "The server could not be reached");
    } finally {
      clearTimeout(timer);
    }

    if (spec.auth !== false && useStore.getState().session.accessToken !== token) {
      throw new ApiClientError(401, "UNAUTHORIZED", "The store session changed.");
    }

    let json: unknown = null;
    try {
      json = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      json = null;
    }

    if (status >= 200 && status < 300) return spec.parse(json);
    throw this.errorFrom(status, json, spec.auth !== false);
  }

  private errorFrom(status: number, json: unknown, authenticated: boolean): ApiClientError {
    let code: ApiErrorKind = "UNKNOWN";
    let message = `Request failed (${status})`;
    let details: Record<string, unknown> | undefined;
    if (isRecord(json) && isRecord(json.error)) {
      const raw = json.error.code;
      if (SERVER_CODES.includes(raw as ApiErrorCode)) code = raw as ApiErrorCode;
      if (typeof json.error.message === "string") message = json.error.message;
      if (isRecord(json.error.details)) details = json.error.details;
    }
    if (code === "UNAUTHORIZED" && authenticated) {
      useStore.getState().clearSession(); // the token is no longer good
    }
    return new ApiClientError(status, code, message, details);
  }

  // -- Authentication --

  async createSession(request: SessionRequest): Promise<SessionResponse> {
    const session = await this.request({
      method: "POST",
      path: "/auth/session",
      body: request,
      auth: false,
      parse: parseSession,
    });
    useStore.getState().setSession(session, request.mode === "guest",
      request.mode === "login" ? request.email : undefined);
    return session;
  }

  async register(email: string, password: string): Promise<SessionResponse> {
    const { accessibilityMode } = useStore.getState();
    const session = await this.request({
      method: "POST",
      path: "/auth/register",
      body: { email, password, accessibility_mode: accessibilityMode },
      auth: false,
      parse: parseSession,
    });
    useStore.getState().setSession(session, false, email);
    return session;
  }

  /** Turns the current guest into an account. The cart and orders stay. */
  async upgradeGuest(email: string, password: string): Promise<SessionResponse> {
    const session = await this.request({
      method: "POST",
      path: "/auth/upgrade",
      body: { email, password },
      parse: parseSession,
    });
    useStore.getState().setSession(session, false, email);
    return session;
  }

  /** The server stops accepting every older token, so the new one replaces it here. */
  async changePassword(currentPassword: string, newPassword: string): Promise<SessionResponse> {
    const session = await this.request({
      method: "POST",
      path: "/auth/password",
      body: { current_password: currentPassword, new_password: newPassword },
      parse: parseSession,
    });
    const { email } = useStore.getState().session;
    useStore.getState().setSession(session, false, email ?? undefined);
    return session;
  }

  /** Emails a new verification code to the signed-in account. */
  sendVerificationCode(): Promise<void> {
    return this.request({ method: "POST", path: "/auth/email/send-code", parse: parseNothing });
  }

  async verifyEmail(code: string): Promise<void> {
    await this.request({ method: "POST", path: "/auth/email/verify", body: { code }, parse: parseNothing });
    useStore.getState().markEmailVerified();
  }

  /** Emails a reset code. The server does not say whether the account exists. */
  forgotPassword(email: string): Promise<void> {
    return this.request({
      method: "POST",
      path: "/auth/password/forgot",
      body: { email },
      auth: false,
      parse: parseNothing,
    });
  }

  /** Sets a new password with the emailed code and signs in. */
  async resetPassword(email: string, code: string, newPassword: string): Promise<SessionResponse> {
    const session = await this.request({
      method: "POST",
      path: "/auth/password/reset",
      body: { email, code, new_password: newPassword },
      auth: false,
      parse: parseSession,
    });
    useStore.getState().setSession(session, false, email);
    return session;
  }

  // -- Catalogue --

  async getStoreLayout(): Promise<StoreLayout> {
    const layout = await this.request({
      method: "GET",
      path: "/store/layout",
      parse: parseWithKeys<StoreLayout>("store layout", ["shelves", "checkout_waypoint_id"]),
    });
    useStore.getState().setLayout(layout);
    return layout;
  }

  getProduct(productId: string): Promise<ProductDetail> {
    return this.request({
      method: "GET",
      path: `/products/${encodeURIComponent(productId)}`,
      parse: parseWithKeys<ProductDetail>("product", ["product_id", "name", "variants"]),
    });
  }

  /**
   * Search the store with a photo (the fallback when the camera cannot be used).
   * `queryText`, when given, takes priority over what the photo shows.
   */
  visualSearch(image: Blob, queryText?: string): Promise<VisualSearchResponse> {
    if (image.size === 0) throw this.imageError("The image file is empty.");
    if (image.size > MAX_UPLOAD_BYTES) throw this.imageError("The image is larger than 2 MB.");
    if (image.type !== "" && !UPLOAD_TYPES.includes(image.type)) {
      throw this.imageError("Use a JPEG, PNG or WebP image.");
    }
    const form = new FormData();
    form.append("image", image, "name" in image ? String(image.name) : "photo.jpg");
    const text = queryText?.trim();
    if (text) form.append("query_text", text);
    return this.request({
      method: "POST",
      path: "/products/visual-search",
      form,
      timeoutMs: UPLOAD_TIMEOUT_MS,
      parse: parseWithKeys<VisualSearchResponse>("search result", [
        "matches",
        "alternatives",
        "is_in_domain",
      ]),
    });
  }

  private imageError(message: string): ApiClientError {
    return new ApiClientError(422, "IMAGE_INVALID", message);
  }

  // -- Cart --

  async getCart(): Promise<CartSummary> {
    const cart = await this.request({ method: "GET", path: "/cart", parse: parseCart });
    useStore.getState().setCart(cart);
    return cart;
  }

  addToCart(variantId: string, quantity = 1): Promise<CartSummary> {
    return this.mutateCart((version) =>
      this.request({
        method: "POST",
        path: "/cart/items",
        body: { variant_id: variantId, quantity },
        ifMatch: version,
        parse: parseCart,
      }),
    );
  }

  setCartItemQuantity(variantId: string, quantity: number): Promise<CartSummary> {
    return this.mutateCart((version) =>
      this.request({
        method: "PATCH",
        path: `/cart/items/${encodeURIComponent(variantId)}`,
        body: { quantity },
        ifMatch: version,
        parse: parseCart,
      }),
    );
  }

  removeFromCart(variantId: string): Promise<CartSummary> {
    return this.mutateCart((version) =>
      this.request({
        method: "DELETE",
        path: `/cart/items/${encodeURIComponent(variantId)}`,
        ifMatch: version,
        parse: parseCart,
      }),
    );
  }

  /**
   * Runs a cart change with the version the store holds (optimistic lock). If the
   * server says the cart changed meanwhile (VERSION_CONFLICT), the cart is reloaded
   * and the change is tried once more; a second conflict is reported to the caller.
   */
  private async mutateCart(
    run: (version: number | null) => Promise<CartSummary>,
  ): Promise<CartSummary> {
    const attempt = async (): Promise<CartSummary> => {
      const version = useStore.getState().cart?.version ?? null;
      const cart = await run(version);
      useStore.getState().setCart(cart);
      return cart;
    };
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof ApiClientError) || error.code !== "VERSION_CONFLICT") throw error;
      await this.getCart();
      return attempt();
    }
  }

  // -- Orders --

  async checkout(shipping: ShippingInfo): Promise<Order> {
    const order = await this.request({
      method: "POST",
      path: "/checkout",
      body: { shipping_info: shipping, payment_method: "SIMULATED" },
      parse: parseWithKeys<Order>("order", ["order_id", "status", "items", "total_amount"]),
    });
    const store = useStore.getState();
    store.setLastOrder(order);
    try {
      await this.getCart(); // the server opened a new, empty cart
    } catch {
      store.clearCart();
    }
    return order;
  }

  /** The shopper's latest orders, newest first. */
  getOrders(): Promise<OrderHistory> {
    return this.request({
      method: "GET",
      path: "/orders",
      parse: parseWithKeys<OrderHistory>("order history", ["orders"]),
    });
  }

  getOrder(orderId: string): Promise<Order> {
    return this.request({
      method: "GET",
      path: `/orders/${encodeURIComponent(orderId)}`,
      parse: parseWithKeys<Order>("order", ["order_id", "status", "items", "total_amount"]),
    });
  }
}

/** The app-wide client. */
export const api = new ApiClient();
