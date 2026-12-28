import { useStore, type Language } from "./store/useStore";

// Every label in the interface. `vi` is typed from `en`, so a missing or extra key
// does not compile. Product names and descriptions come from the database.

const en = {
  tagline: "Browse the shelves, ask the shopkeeper, or search with a photo.",
  language: "Language",
  // Entrance
  enterGuest: "Enter as guest",
  guestHint: "No account needed.",
  accountToggle: "Sign in or create an account",
  signIn: "Sign in",
  register: "Create account",
  haveAccount: "I already have an account",
  needAccount: "I need an account",
  email: "Email",
  password: "Password",
  passwordHint: "At least 8 characters",
  signInFailed: "That email and password do not match.",
  registerFailed: "Could not create the account. Check the email, or sign in if you already have one.",
  // Header
  connection: {
    idle: "Shopkeeper offline",
    connecting: "Connecting…",
    connected: "Shopkeeper online",
    reconnecting: "Reconnecting…",
    disconnected: "Shopkeeper offline",
  },
  accessibility: "Accessibility",
  accessibilityMode: "Accessibility mode",
  highContrast: "High contrast",
  cart: "Cart",
  leave: "Leave store",
  // Catalog
  products: "Products",
  all: "All",
  filter: "Filter by type",
  aisle: (code: string) => `Aisle ${code}`,
  goToAisle: (code: string) => `Walk to aisle ${code}`,
  kinds: { shirt: "Shirts", jacket: "Jackets", pants: "Pants", shoes: "Shoes" },
  catalogLoading: "Loading the catalog…",
  catalogFailed: "The product catalog could not be loaded.",
  catalogRetry: "Load again",
  // 3D store
  store3d: "Virtual store",
  store3dHelp: "3D store. Use WASD to move, E to inspect, and Escape to release the mouse.",
  store3dLoading: "Opening the 3D store…",
  store3dUnavailable: "The 3D store is not available. You can still shop below.",
  store3dRetry: "Try 3D again",
  // Assistant
  assistant: "Ask the shopkeeper",
  conversation: "Conversation",
  you: "You",
  shopkeeper: "Shopkeeper",
  greeting: "Hi! What are you looking for today?",
  suggestions: ["Do you have a blue shirt?", "Show me jackets", "Which shoes are in stock?"],
  message: "Message",
  messagePlaceholder: "Type a message…",
  send: "Send",
  readAloud: "Read replies aloud",
  thinking: "Thinking…",
  chatFailed: "Sorry, I can't answer right now. You can still browse and order from the catalog.",
  microphone: "Microphone",
  micOff: "Off",
  micPtt: "Push to talk",
  micVad: "Detect speech",
  holdToTalk: "Hold to talk",
  micBlocked: "The microphone is unavailable. Type a message instead.",
  camera: "Camera",
  cameraOn: "Turn on",
  cameraOff: "Turn off",
  cameraPreview: "Camera preview",
  cameraBlocked: "The camera is unavailable. Upload a photo below.",
  cameraSearchFailed: "Camera search could not start. Try uploading a photo.",
  lowLight: "Move the item into better light.",
  overexposed: "Move the item away from direct light.",
};

export type Text = typeof en;

const vi: Text = {
  tagline: "Dạo các kệ hàng, hỏi người bán hoặc tìm bằng ảnh.",
  language: "Ngôn ngữ",
  enterGuest: "Vào cửa hàng ngay",
  guestHint: "Không cần tài khoản.",
  accountToggle: "Đăng nhập hoặc tạo tài khoản",
  signIn: "Đăng nhập",
  register: "Tạo tài khoản",
  haveAccount: "Mình đã có tài khoản",
  needAccount: "Mình chưa có tài khoản",
  email: "Email",
  password: "Mật khẩu",
  passwordHint: "Ít nhất 8 ký tự",
  signInFailed: "Email hoặc mật khẩu không đúng.",
  registerFailed: "Chưa tạo được tài khoản. Kiểm tra lại email, hoặc đăng nhập nếu bạn đã có tài khoản.",
  connection: {
    idle: "Người bán chưa trực tuyến",
    connecting: "Đang kết nối…",
    connected: "Người bán đang trực tuyến",
    reconnecting: "Đang kết nối lại…",
    disconnected: "Người bán chưa trực tuyến",
  },
  accessibility: "Hỗ trợ tiếp cận",
  accessibilityMode: "Chế độ hỗ trợ tiếp cận",
  highContrast: "Tương phản cao",
  cart: "Giỏ hàng",
  leave: "Rời cửa hàng",
  products: "Sản phẩm",
  all: "Tất cả",
  filter: "Lọc theo loại",
  aisle: (code) => `Kệ ${code}`,
  goToAisle: (code) => `Đi tới kệ ${code}`,
  kinds: { shirt: "Áo sơ mi", jacket: "Áo khoác", pants: "Quần", shoes: "Giày" },
  catalogLoading: "Đang tải sản phẩm…",
  catalogFailed: "Chưa tải được danh sách sản phẩm.",
  catalogRetry: "Tải lại",
  store3d: "Cửa hàng ảo",
  store3dHelp: "Cửa hàng 3D. Dùng WASD để di chuyển, E để xem sản phẩm, Escape để thả chuột.",
  store3dLoading: "Đang mở cửa hàng 3D…",
  store3dUnavailable: "Chưa có cửa hàng 3D. Bạn vẫn mua sắm được ở bên dưới.",
  store3dRetry: "Thử lại 3D",
  assistant: "Hỏi người bán",
  conversation: "Cuộc trò chuyện",
  you: "Bạn",
  shopkeeper: "Người bán",
  greeting: "Chào bạn! Hôm nay bạn tìm gì?",
  suggestions: ["Có áo sơ mi xanh không?", "Cho mình xem áo khoác", "Giày nào còn hàng?"],
  message: "Tin nhắn",
  messagePlaceholder: "Nhập tin nhắn…",
  send: "Gửi",
  readAloud: "Đọc to câu trả lời",
  thinking: "Đang trả lời…",
  chatFailed: "Xin lỗi, hiện mình chưa trả lời được. Bạn vẫn có thể xem và đặt hàng từ danh sách sản phẩm.",
  microphone: "Micro",
  micOff: "Tắt",
  micPtt: "Nhấn giữ để nói",
  micVad: "Tự nhận giọng nói",
  holdToTalk: "Giữ để nói",
  micBlocked: "Không dùng được micro. Bạn hãy nhập tin nhắn.",
  camera: "Camera",
  cameraOn: "Bật",
  cameraOff: "Tắt",
  cameraPreview: "Hình từ camera",
  cameraBlocked: "Không dùng được camera. Bạn hãy tải ảnh lên bên dưới.",
  cameraSearchFailed: "Chưa mở được tìm kiếm bằng camera. Bạn hãy thử tải ảnh lên.",
  lowLight: "Bạn đưa món đồ ra chỗ sáng hơn nhé.",
  overexposed: "Bạn tránh để ánh sáng chiếu thẳng vào món đồ nhé.",
};

const TEXT: Record<Language, Text> = { en, vi };

const PRICE: Record<Language, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en", { style: "currency", currency: "VND" }),
  vi: new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }),
};

export const getText = (language: Language = useStore.getState().language): Text => TEXT[language];

export const formatPrice = (amount: number, language: Language): string =>
  PRICE[language].format(amount);

/** Labels and price format for the language the shopper selected. */
export function useText() {
  const language = useStore((state) => state.language);
  return { t: TEXT[language], price: (amount: number) => formatPrice(amount, language), language };
}
