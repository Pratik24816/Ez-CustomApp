import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useRef, useState} from 'preact/hooks';

import {fetchCustomerOrders} from './orders';
import {getOrderStatus} from './order-status';

/** @typedef {import('./orders').CustomerOrder} CustomerOrder */
/** @typedef {'ALL' | 'Processing' | 'Delivered' | 'Returned' | 'Refunded' | 'Cancelled'} StatusFilter */

/** @type {{id: StatusFilter, label: string}[]} */
const STATUS_FILTERS = [
  {id: 'ALL', label: 'All'},
  {id: 'Processing', label: 'Processing'},
  {id: 'Delivered', label: 'Delivered'},
  {id: 'Returned', label: 'Returned'},
  {id: 'Refunded', label: 'Refunded'},
  {id: 'Cancelled', label: 'Cancelled'},
];

/**
 * Open the custom-order-details extension for this order.
 * Shopify's account URL uses only the numeric order id. A full GID
 * contains "gid://", and the colon splits that URL.
 * @param {CustomerOrder} order
 */
function openOrderDetails(order) {
  const orderId = order.id.split('/').pop();

  shopify.navigation.navigate(
    `extension:custom-order-details/customer-account.order.page.render/${orderId}`,
  );
}

/**
 * @param {CustomerOrder} order
 * @returns {string}
 */
function productSummary(order) {
  const lineItems = order.lineItems?.nodes ?? [];

  if (lineItems.length === 0) {
    return 'No products';
  }

  const extra = lineItems.length - 1;
  return extra > 0
    ? `${lineItems[0].name} and ${extra} more`
    : lineItems[0].name;
}

/**
 * @param {CustomerOrder} order
 * @returns {import('./orders').ProductImage | null}
 */
function productImage(order) {
  const lineItems = order.lineItems?.nodes ?? [];
  return lineItems.find((item) => item.image?.url)?.image ?? null;
}

/**
 * @param {CustomerOrder} order
 * @returns {string}
 */
function formatTotal(order) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: order.totalPrice.currencyCode,
  }).format(Number(order.totalPrice.amount));
}

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const [orders, setOrders] = useState(/** @type {CustomerOrder[]} */ ([]));
  const [hasNextPage, setHasNextPage] = useState(false);
  const [endCursor, setEndCursor] = useState(/** @type {string | null} */ (null));
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState(
    /** @type {StatusFilter} */ ('ALL'),
  );
  const inFlightRef = useRef(false);

  useEffect(() => {
    loadOrders(null);
  }, []);

  /**
   * @param {string | null} after
   */
  async function loadOrders(after) {
    if (inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
    const isNextPage = after !== null;

    if (isNextPage) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }

    try {
      setError('');

      const result = await fetchCustomerOrders(after);

      setOrders((currentOrders) =>
        isNextPage
          ? [...currentOrders, ...result.nodes]
          : result.nodes,
      );
      setHasNextPage(result.pageInfo.hasNextPage);
      setEndCursor(result.pageInfo.endCursor);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load orders',
      );
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      setLoadingMore(false);
    }
  }

  function loadMore() {
    if (!endCursor || inFlightRef.current) {
      return;
    }

    loadOrders(endCursor);
  }

  const visibleOrders = statusFilter === 'ALL'
    ? orders
    : orders.filter((order) => getOrderStatus(order) === statusFilter);

  if (loading && orders.length === 0) {
    return (
      <s-page heading="Orders">
        <s-section>
          <s-stack direction="block" gap="base">
            <s-spinner />
            <s-text>Loading orders...</s-text>
          </s-stack>
        </s-section>
      </s-page>
    );
  }

  if (error && orders.length === 0) {
    return (
      <s-page heading="Orders">
        <s-section>
          <s-stack direction="block" gap="base">
            <s-banner tone="critical" heading="Unable to load orders">
              {error === 'Unable to load orders' ? null : error}
            </s-banner>
            <s-button type="button" onClick={() => loadOrders(null)}>
              Try Again
            </s-button>
          </s-stack>
        </s-section>
      </s-page>
    );
  }

  if (orders.length === 0) {
    return (
      <s-page heading="Orders">
        <s-section>
          <s-text>No orders found.</s-text>
        </s-section>
      </s-page>
    );
  }

  return (
    <s-page heading="Orders">
      <s-stack direction="block" gap="base">
        <s-stack direction="inline" gap="base" inlineSize="100%">
          {STATUS_FILTERS.map((filter) => (
            <s-button
              key={filter.id}
              type="button"
              variant={statusFilter === filter.id ? 'primary' : 'secondary'}
              onClick={() => setStatusFilter(filter.id)}
            >
              {filter.label}
            </s-button>
          ))}
        </s-stack>

        {visibleOrders.length === 0 ? (
          <s-text>No orders found for this status.</s-text>
        ) : visibleOrders.map((order) => {
          const image = productImage(order);

          return (
            <s-section key={order.id}>
              <s-stack direction="inline" gap="base" alignItems="start" inlineSize="100%">
                {image ? (
                  <s-box inlineSize="64px" blockSize="64px">
                    <s-image
                      src={image.url}
                      alt={image.altText || productSummary(order)}
                      inlineSize="fill"
                      aspectRatio="1"
                      objectFit="cover"
                      borderRadius="base"
                    />
                  </s-box>
                ) : (
                  <s-box
                    inlineSize="64px"
                    blockSize="64px"
                    padding="small"
                    borderRadius="base"
                    background="subdued"
                  >
                    <s-text>No image</s-text>
                  </s-box>
                )}

                <s-stack direction="block" gap="small" inlineSize="100%">
                  <s-stack
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                    inlineSize="100%"
                    gap="base"
                  >
                    <s-text type="strong">{order.name}</s-text>
                    <s-text>{formatTotal(order)}</s-text>
                  </s-stack>

                  <s-text>
                    {new Date(order.createdAt).toLocaleDateString()}
                  </s-text>
                  <s-text>{productSummary(order)}</s-text>
                  <s-badge>{getOrderStatus(order)}</s-badge>
                  <s-button type="button" onClick={() => openOrderDetails(order)}>
                    View Order
                  </s-button>
                </s-stack>
              </s-stack>
            </s-section>
          );
        })}

        {error ? (
          <s-stack direction="block" gap="base">
            <s-banner tone="critical" heading="Unable to load orders">
              {error === 'Unable to load orders' ? null : error}
            </s-banner>
            <s-button type="button" onClick={loadMore} disabled={loadingMore}>
              Try Again
            </s-button>
          </s-stack>
        ) : null}

        {hasNextPage ? (
          <s-button
            onClick={loadMore}
            disabled={loadingMore || !endCursor}
            loading={loadingMore}
          >
            {loadingMore ? 'Loading...' : 'Load more'}
          </s-button>
        ) : null}
      </s-stack>
    </s-page>
  );
}