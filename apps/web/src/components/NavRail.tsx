import { useShallow } from "zustand/react/shallow";
import { useDarkMode } from "../hooks/useAppearance";
import { useText } from "../i18n";
import { selectCartItemCount, selectUnreadCount, useStore } from "../store/useStore";
import { Icon, type IconName } from "./Icon";

interface ItemProps {
  icon: IconName;
  label: string;
  onClick: () => void;
  count?: number;
  countLabel?: string;
  /** Where the item is shown; the phone bar has room for five. */
  only?: "wide" | "stacked" | "phone";
  opensPanel?: boolean;
}

function Item({ icon, label, onClick, count = 0, countLabel, only, opensPanel }: ItemProps) {
  return <li className={only ? "only-" + only : undefined}>
    <button onClick={onClick} aria-haspopup={opensPanel ? "dialog" : undefined}>
      <span className="nav-icon"><Icon name={icon} />
        {count > 0 && <span className="count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}</span>
      <span>{label}</span>
      {count > 0 && <span className="sr-only"> ({countLabel ?? count})</span>}
    </button>
  </li>;
}

export function NavRail({ jumpTo }: { jumpTo: (id: string) => void }) {
  const { t } = useText();
  const dark = useDarkMode();
  const { cart, unread, favorites, highContrast } = useStore(useShallow((state) => ({
    cart: selectCartItemCount(state),
    unread: selectUnreadCount(state),
    favorites: state.favorites.length,
    highContrast: state.highContrast,
  })));
  const { openPanel, setTheme } = useStore.getState();

  return <nav className="rail" aria-label={t.navigation}>
    <ul>
      <Item icon="store" label={t.storeHome} onClick={() => jumpTo("catalog")} />
      <Item icon="chat" label={t.assistantShort} only="stacked" onClick={() => jumpTo("assistant")} />
      <Item icon="heart" label={t.favorites} only="wide" count={favorites} opensPanel onClick={() => openPanel("favorites")} />
      <Item icon="cart" label={t.cart} count={cart} onClick={() => jumpTo("cart")} />
      <Item icon="orders" label={t.orders} only="wide" opensPanel onClick={() => openPanel("orders")} />
      <Item icon="bell" label={t.notifications} count={unread} countLabel={t.unread(unread)} opensPanel
        onClick={() => openPanel("notifications")} />
      <Item icon="more" label={t.more} only="phone" opensPanel onClick={() => openPanel("more")} />
    </ul>
    <ul className="only-wide">
      {!highContrast && <Item icon={dark ? "sun" : "moon"} label={dark ? t.lightMode : t.darkMode}
        onClick={() => setTheme(dark ? "light" : "dark")} />}
      <Item icon="settings" label={t.settings} opensPanel onClick={() => openPanel("settings")} />
      <Item icon="account" label={t.account} opensPanel onClick={() => openPanel("account")} />
    </ul>
  </nav>;
}
