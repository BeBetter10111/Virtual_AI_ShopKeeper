import { useText } from "../i18n";
import { useStore, type Panel } from "../store/useStore";
import { AccountPanel } from "./AccountPanel";
import { Drawer } from "./Drawer";
import { FavoritesPanel } from "./FavoritesPanel";
import { Icon } from "./Icon";
import { NotificationsPanel } from "./NotificationsPanel";
import { OrdersPanel } from "./OrdersPanel";
import { SettingsPanel } from "./SettingsPanel";

/** What does not fit in the phone's bottom bar. */
function MorePanel() {
  const { t } = useText();
  const { openPanel } = useStore.getState();
  return <ul className="more-list">
    <li><button onClick={() => openPanel("favorites")}><Icon name="heart" />{t.favorites}</button></li>
    <li><button onClick={() => openPanel("orders")}><Icon name="orders" />{t.orders}</button></li>
    <li><button onClick={() => openPanel("settings")}><Icon name="settings" />{t.settings}</button></li>
    <li><button onClick={() => openPanel("account")}><Icon name="account" />{t.account}</button></li>
  </ul>;
}

const PANELS: Record<Panel, () => React.ReactNode> = {
  favorites: FavoritesPanel,
  orders: OrdersPanel,
  notifications: NotificationsPanel,
  settings: SettingsPanel,
  account: AccountPanel,
  more: MorePanel,
};

export function PanelHost() {
  const { t } = useText();
  const panel = useStore((state) => state.ui.panel);
  if (!panel) return null;
  const Content = PANELS[panel];
  return <Drawer key={panel} title={t[panel]}><Content /></Drawer>;
}
