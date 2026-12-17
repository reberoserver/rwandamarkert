import { useState } from 'react';
import { Bell, Heart, Scale, ShoppingBag, Trash2, CheckCircle2 } from 'lucide-react';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  FavoriteItem,
  NotificationItem,
  OrderRecord,
  PriceAlertItem,
  Product,
  ProductListing,
  PublicUser,
} from '../../shared/types.ts';
import { convertAmount, formatDateShort, formatMoney, getCountryName } from '../utils/format.ts';
import type { CatalogItem } from './MarketplaceView.tsx';

export interface CartEntry {
  listing: ProductListing;
  product: Product;
  quantity: number;
}

interface CustomerDashboardProps {
  user: PublicUser | null;
  catalog: CatalogItem[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  favorites: FavoriteItem[];
  priceAlerts: PriceAlertItem[];
  notifications: NotificationItem[];
  orders: OrderRecord[];
  compareIds: string[];
  recentlyViewedIds: string[];
  cart: CartEntry[];
  authToken: string | null;
  onRequireAuth: () => void;
  onSelectProduct: (productId: string) => void;
  onToggleFavorite: (productId: string) => void;
  onDeleteAlert: (alertId: string) => Promise<void>;
  onToggleCompare: (productId: string) => void;
  onUpdateCartQty: (listingId: string, qty: number) => void;
  onClearCart: () => void;
  onMarkNotificationsRead: () => Promise<void>;
  onOrderCreated: () => Promise<void>;
}

type CustomerTab = 'overview' | 'favorites' | 'alerts' | 'comparisons' | 'recent' | 'cart' | 'settings';

export function CustomerDashboard({
  user,
  catalog,
  countries,
  currencies,
  deliveryDestinations,
  selectedCountry,
  selectedCurrency,
  favorites,
  priceAlerts,
  notifications,
  orders,
  compareIds,
  recentlyViewedIds,
  cart,
  authToken,
  onRequireAuth,
  onSelectProduct,
  onToggleFavorite,
  onDeleteAlert,
  onToggleCompare,
  onUpdateCartQty,
  onClearCart,
  onMarkNotificationsRead,
  onOrderCreated,
}: CustomerDashboardProps) {
  const [tab, setTab] = useState<CustomerTab>('overview');
  const activeCountryCode = selectedCountry || user?.countryCode || 'RW';
  const activeCountryName = getCountryName(activeCountryCode, countries);
  const countryZones = deliveryDestinations.filter(
    (d) => d.countryCode === activeCountryCode && d.isActive,
  );
  const [shippingAddress, setShippingAddress] = useState(
    countryZones[0] ? `${countryZones[0].cityOrZone}, ${activeCountryName}` : 'KG 14 Ave, Kimihurura, Kigali',
  );
  const [paymentProvider, setPaymentProvider] = useState('MTN MoMo Rwanda');
  const [orderMessage, setOrderMessage] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);

  if (!user || !authToken) {
    return (
      <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">Customer Watchlist & Account Portal</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Sign in or start a Demo Customer session to manage saved products, price drop alerts, side-by-side comparisons, and platform orders.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          Sign In or Try Demo Customer
        </button>
      </div>
    );
  }

  const favoriteProducts = catalog.filter((c) => favorites.some((f) => f.productId === c.product.id));
  const comparedProducts = catalog.filter((c) => compareIds.includes(c.product.id));
  const recentProducts = recentlyViewedIds
    .map((id) => catalog.find((c) => c.product.id === id))
    .filter((x): x is CatalogItem => Boolean(x));

  const cartSubtotalDisplay = cart.reduce((sum, entry) => {
    const unit = convertAmount(entry.listing.currentPrice, entry.listing.currencyCode, selectedCurrency, currencies);
    return sum + unit * entry.quantity;
  }, 0);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!authToken || cart.length === 0) return;
    setOrderError(null);
    setOrderMessage(null);
    setPlacingOrder(true);
    try {
      const resp = await fetch('/api/customer/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          shippingAddress,
          paymentProvider,
          countryCode: activeCountryCode,
          items: cart.map((c) => ({ listingId: c.listing.id, quantity: c.quantity })),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to place order.');
      onClearCart();
      await onOrderCreated();
      setOrderMessage(
        `Order ${json.order.orderNumber} recorded (${Number(json.order.totalAmount).toLocaleString()} ${json.order.currencyCode}).`,
      );
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setPlacingOrder(false);
    }
  }

  const navItems: { id: CustomerTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'favorites', label: `Favorites (${favoriteProducts.length})` },
    { id: 'alerts', label: `Price Alerts (${priceAlerts.length})` },
    { id: 'comparisons', label: `Comparisons (${comparedProducts.length})` },
    { id: 'recent', label: `Recently Viewed (${recentProducts.length})` },
    { id: 'cart', label: `Cart & Orders (${cart.reduce((a, c) => a + c.quantity, 0)})` },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-3 border border-slate-200 bg-white rounded-xl p-3 space-y-1">
        <div className="px-3 py-2 mb-2 border-b border-slate-100">
          <p className="text-sm font-semibold text-slate-900">{user.fullName}</p>
          <p className="text-xs text-slate-500">{user.email}</p>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              tab === item.id
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </aside>

      <div className="lg:col-span-9 space-y-6">
        {tab === 'overview' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Saved Products</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{favoriteProducts.length}</p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Active Price Alerts</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{priceAlerts.length}</p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Compare Queue</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{comparedProducts.length}</p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Platform Orders</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{orders.length}</p>
              </div>
            </div>

            <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Notifications & Price Drops</h2>
                {notifications.some((n) => !n.isRead) ? (
                  <button
                    type="button"
                    onClick={onMarkNotificationsRead}
                    className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Mark all read
                  </button>
                ) : null}
              </div>
              {notifications.length === 0 ? (
                <p className="text-sm text-slate-500">No notifications yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {notifications.map((n) => (
                    <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                      <div>
                        <p className={`text-sm font-medium ${n.isRead ? 'text-slate-700' : 'text-slate-900'}`}>
                          {n.title}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">{n.body}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 whitespace-nowrap">
                        {formatDateShort(n.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {tab === 'favorites' ? (
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Heart className="w-4 h-4 text-emerald-700" />
              My Saved Products
            </h2>
            {favoriteProducts.length === 0 ? (
              <p className="text-sm text-slate-500">Save products from the marketplace to monitor price shifts here.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {favoriteProducts.map(({ product, analytics }) => (
                  <div key={product.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product.id)}
                        className="text-sm font-semibold text-slate-900 hover:text-emerald-700 text-left"
                      >
                        {product.name}
                      </button>
                      <p className="text-xs text-slate-500">
                        Lowest available:{' '}
                        {analytics.cheapestPrice !== null
                          ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                          : 'Unavailable'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(product.id)}
                      className="text-xs font-medium text-red-600 hover:text-red-700"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'alerts' ? (
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-700" />
              Target Price Alerts
            </h2>
            {priceAlerts.length === 0 ? (
              <p className="text-sm text-slate-500">Open any product comparison page to create a price drop alert.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {priceAlerts.map((alert) => {
                  const prod = catalog.find((c) => c.product.id === alert.productId)?.product;
                  return (
                    <div key={alert.id} className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <button
                          type="button"
                          onClick={() => onSelectProduct(alert.productId)}
                          className="text-sm font-semibold text-slate-900 hover:text-emerald-700"
                        >
                          {prod?.name ?? alert.productId}
                        </button>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Target: {formatMoney(alert.targetPrice, alert.currencyCode, currencies)} ·{' '}
                          {alert.lastTriggeredAt
                            ? `Triggered ${formatDateShort(alert.lastTriggeredAt)}`
                            : 'Monitoring active listings'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteAlert(alert.id)}
                        aria-label={`Delete alert for ${prod?.name ?? 'product'}`}
                        className="p-2 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'comparisons' ? (
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Scale className="w-4 h-4 text-slate-700" />
              Side-by-Side Product Comparison
            </h2>
            {comparedProducts.length === 0 ? (
              <p className="text-sm text-slate-500">Click the scale icon on any marketplace cards to compare them side by side.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-4">Product</th>
                      <th className="py-2 px-4">Brand</th>
                      <th className="py-2 px-4 text-right">Sellers</th>
                      <th className="py-2 px-4 text-right">Lowest ({selectedCurrency})</th>
                      <th className="py-2 pl-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparedProducts.map(({ product, listings, analytics }) => (
                      <tr key={product.id}>
                        <td className="py-3 pr-4 font-medium text-slate-900">{product.name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{product.brand}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{listings.length}</td>
                        <td className="py-3 px-4 text-right font-semibold tabular-nums text-emerald-700">
                          {analytics.cheapestPrice !== null
                            ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                            : '—'}
                        </td>
                        <td className="py-3 pl-4 text-right">
                          <button
                            type="button"
                            onClick={() => onToggleCompare(product.id)}
                            className="text-xs text-red-600 hover:underline"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {tab === 'recent' ? (
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Recently Viewed Products</h2>
            {recentProducts.length === 0 ? (
              <p className="text-sm text-slate-500">Products you inspect in the marketplace will appear here.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentProducts.map(({ product, analytics }) => (
                  <div key={product.id} className="py-3 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product.id)}
                      className="text-sm font-medium text-slate-900 hover:text-emerald-700"
                    >
                      {product.name}
                    </button>
                    <span className="text-sm font-semibold tabular-nums text-slate-700">
                      {analytics.cheapestPrice !== null
                        ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                        : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'cart' ? (
          <div className="space-y-6">
            <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-700" />
                  Platform Checkout Cart (Internal Verified Vendors Only)
                </h2>
              </div>

              {orderMessage ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-lg flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {orderMessage}
                </div>
              ) : null}
              {orderError ? (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-lg">
                  {orderError}
                </div>
              ) : null}

              {cart.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Your internal checkout cart is empty. External store listings open directly on the merchant website.
                </p>
              ) : (
                <form onSubmit={handleCheckout} className="space-y-4">
                  <div className="divide-y divide-slate-100">
                    {cart.map((entry) => (
                      <div key={entry.listing.id} className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{entry.product.name}</p>
                          <p className="text-xs text-slate-500">
                            {entry.listing.sellerName} ·{' '}
                            {formatMoney(entry.listing.currentPrice, entry.listing.currencyCode, currencies)} each
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={50}
                            aria-label={`Quantity for ${entry.product.name}`}
                            value={entry.quantity}
                            onChange={(e) => onUpdateCartQty(entry.listing.id, Number(e.target.value))}
                            className="w-16 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
                    <div>
                      <label htmlFor="ship-addr" className="block text-xs font-medium text-slate-700 mb-1">
                        {activeCountryName} Delivery Address
                      </label>
                      <input
                        id="ship-addr"
                        type="text"
                        required
                        minLength={5}
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      {countryZones.length > 0 ? (
                        <p className="text-[11px] text-slate-500 mt-1">
                          Active zones: {countryZones.map((z) => z.cityOrZone).join(' · ')}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <label htmlFor="pay-prov" className="block text-xs font-medium text-slate-700 mb-1">
                        Payment Method Foundation
                      </label>
                      <select
                        id="pay-prov"
                        value={paymentProvider}
                        onChange={(e) => setPaymentProvider(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="MTN MoMo Rwanda">MTN MoMo</option>
                        <option value="Airtel Money">Airtel Money</option>
                        <option value="M-Pesa East Africa">M-Pesa East Africa</option>
                        <option value="Mobile Money / Card (Regional)">Visa / Mastercard</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                    <span className="text-sm font-semibold text-slate-900 tabular-nums">
                      Subtotal: {formatMoney(cartSubtotalDisplay, selectedCurrency, currencies)}
                    </span>
                    <button
                      type="submit"
                      disabled={placingOrder}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      {placingOrder ? 'Recording Order...' : 'Place Platform Order'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Order History ({orders.length})</h3>
              {orders.length === 0 ? (
                <p className="text-sm text-slate-500">No orders placed yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <div key={o.id} className="py-3 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-semibold text-slate-900 font-mono">{o.orderNumber}</p>
                        <p className="text-xs text-slate-500">
                          {o.paymentProvider} · {o.shippingAddress}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <span className="font-semibold text-slate-900">
                          {o.totalAmount.toLocaleString()} {o.currencyCode}
                        </span>
                        <div className="text-xs text-emerald-700 capitalize">{o.status}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {tab === 'settings' ? (
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Customer Account Settings</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pt-2">
              <div className="border border-slate-200 rounded-lg p-3">
                <dt className="text-xs text-slate-500">Account Name</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{user.fullName}</dd>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <dt className="text-xs text-slate-500">Role</dt>
                <dd className="font-medium text-slate-900 mt-0.5 capitalize">{user.role.replace(/_/g, ' ')}</dd>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <dt className="text-xs text-slate-500">Default Country</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{user.countryCode}</dd>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <dt className="text-xs text-slate-500">Preferred Display Currency</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{selectedCurrency}</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </div>
    </div>
  );
}
