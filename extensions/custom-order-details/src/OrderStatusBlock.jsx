import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';

import {fetchOrderDetails} from './order-summary';
import {buildAccountStatusCards} from './account-status';
import {
  calculateCancelItems,
  getOrderActions,
  requestOrderCancellation,
  requestOrderReturn,
} from './order-actions';
import {
  activeFulfillments,
  addressLines,
  // buyAgainUrl,
  deliveryEventAt,
  formatDate,
  formatDateTime,
  formatDeliveryStatus,
  formatMoney,
  formatOrderFulfillmentStatus,
  formatShippingAmount,
  fulfillmentHeading,
  fulfillmentProductRows,
  hasPositiveAmount,
  humanizeStatus,
  isAwaitingFulfillment,
  orderDeliveryStatus,
  orderPrimaryHeading,
  sumDiscounts,
  unfulfilledRemainderLines,
} from './format';

/** @typedef {import('./order-summary').OrderDetails} OrderDetails */
/** @typedef {import('./order-summary').OrderFulfillment} OrderFulfillment */
/** @typedef {import('./order-summary').OrderLine} OrderLine */
/** @typedef {import('./order-summary').OrderTransaction} OrderTransaction */

export default function extension() {
  render(<OrderDetailsPage />, document.body);
}

/**
 * @param {{value: any, subscribe?: (listener: (value: any) => void) => () => void} | undefined} signal
 */
function useShopifySignal(signal) {
  const [value, setValue] = useState(signal?.value);

  useEffect(() => {
    if (!signal?.subscribe) {
      setValue(signal?.value);
      return undefined;
    }

    setValue(signal.value);

    return signal.subscribe((nextValue) => {
      setValue(nextValue);
    });
  }, [signal]);

  return value;
}

function OrderDetailsPage() {
  const order = useShopifySignal(shopify.order);
  const extensionLines = useShopifySignal(shopify.lines) ?? [];
  const accountEmail = useShopifySignal(shopify.buyerIdentity?.email);
  const extensionAddress = useShopifySignal(shopify.shippingAddress);
  const [details, setDetails] = useState(/** @type {OrderDetails | null} */ (null));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!order?.id) {
      return undefined;
    }

    let cancelled = false;
    setDetails(null);
    setError('');
    setLoading(true);

    fetchOrderDetails(order.id)
      .then((result) => {
        if (!cancelled) {
          setDetails(result);
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          const message = loadError instanceof Error
            ? loadError.message
            : 'Unable to load order details';
          setError(message);
          console.error(message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [order?.id, reloadToken]);

  function reloadDetails() {
    setReloadToken((value) => value + 1);
  }

  if (!order) {
    return (
      <s-page heading="Order">
        <s-section>
          <s-stack direction="block" gap="base">
            <s-spinner />
            <s-text>Loading order...</s-text>
          </s-stack>
        </s-section>
      </s-page>
    );
  }

  const subheading = pageSubheading(order, details);
  // const reorderUrl = buyAgainUrl(shopify.shop, details?.lineItems?.nodes);

  return (
    <s-page
      heading={`Order ${order.name}`}
      subheading={subheading}
      inlineSize="base"
    >
      <s-button
        slot="breadcrumb-actions"
        href="extension:custom-orders"
        accessibilityLabel="Back to orders"
      >
        Orders
      </s-button>

      {/* Buy again button — temporarily disabled
      {reorderUrl ? (
        <s-button
          slot="primary-action"
          href={reorderUrl}
          target="_blank"
          variant="secondary"
          accessibilityLabel="Buy these items again"
        >
          Buy again
        </s-button>
      ) : null}
      */}

      <s-stack direction="block" gap="base">
        {loading ? (
          <s-section>
            <s-stack direction="block" gap="base">
              <s-spinner />
              <s-text>Loading order details...</s-text>
            </s-stack>
          </s-section>
        ) : null}

        {error ? (
          <s-banner tone="critical" heading="Unable to load order details">
            {error}
          </s-banner>
        ) : null}

        {!loading && !details && !error ? (
          <s-banner tone="warning" heading="Order unavailable">
            This order could not be retrieved.
          </s-banner>
        ) : null}

        {details ? <AccountStatusWalkthrough details={details} /> : null}

        {details ? <FulfillmentCard details={details} /> : null}

        {details ? (
          <OrderActionsCard details={details} onCompleted={reloadDetails} />
        ) : null}

        {!loading && (details || error) ? (
          <ProductCard
            lines={details?.lineItems?.nodes}
            fallbackLines={error ? extensionLines : []}
            details={details}
          />
        ) : null}

        {details ? (
          <CustomerCard
            details={details}
            accountEmail={accountEmail}
            extensionAddress={extensionAddress}
          />
        ) : null}
      </s-stack>
    </s-page>
  );
}

/**
 * @param {{processedAt?: string, cancelledAt?: string, confirmationNumber?: string}} order
 * @param {OrderDetails | null} details
 */
function pageSubheading(order, details) {
  if (order.cancelledAt || details?.cancelledAt) {
    return `Cancelled ${formatDate(order.cancelledAt || details?.cancelledAt)}`;
  }

  const processedAt = order.processedAt || details?.processedAt;
  if (!processedAt) {
    return undefined;
  }

  const confirmation = order.confirmationNumber || details?.confirmationNumber;
  const confirmed = `Confirmed ${formatDate(processedAt)}`;

  return confirmation ? `${confirmed} from order ${confirmation}` : confirmed;
}

/**
 * @param {import('./order-summary').EditableLineItem[]} editableLineItems
 * @returns {Record<string, {selected: boolean, quantity: number}>}
 */
function buildInitialCancelSelection(editableLineItems) {
  /** @type {Record<string, {selected: boolean, quantity: number}>} */
  const next = {};
  const selectByDefault = editableLineItems.length === 1;

  for (const item of editableLineItems) {
    const id = item.lineItem?.id;
    if (!id || item.quantity < 1) {
      continue;
    }

    next[id] = {
      selected: selectByDefault,
      quantity: item.quantity,
    };
  }

  return next;
}

/**
 * @param {Record<string, {selected: boolean, quantity: number}>} selection
 * @returns {Array<{lineItemId: string, quantity: number}>}
 */
function selectedCancelRemovals(selection) {
  return Object.entries(selection)
    .filter(([, value]) => value.selected && value.quantity > 0)
    .map(([lineItemId, value]) => ({
      lineItemId,
      quantity: value.quantity,
    }));
}

/**
 * Cancel items (Shopify self-serve) + Return after Delivered.
 * @param {{details: OrderDetails, onCompleted: () => void}} props
 */
function OrderActionsCard({details, onCompleted}) {
  const actions = getOrderActions(details);
  const editableLineItems = actions.editableLineItems ?? [];
  const ineligibleLineItems = actions.ineligibleLineItems ?? [];

  const [busyAction, setBusyAction] = useState(/** @type {'' | 'cancel' | 'return'} */ (''));
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [cancelSubmitted, setCancelSubmitted] = useState(false);
  const [returnSubmitted, setReturnSubmitted] = useState(false);
  const [cancelSelection, setCancelSelection] = useState(() => (
    buildInitialCancelSelection(editableLineItems)
  ));
  const [estimatedRefund, setEstimatedRefund] = useState(
    /** @type {import('./order-summary').Money | null} */ (null),
  );
  const [estimateLoading, setEstimateLoading] = useState(false);
  const [estimateError, setEstimateError] = useState('');

  const showCancel = actions.canCancel && !cancelSubmitted;
  const showReturn = actions.canReturn && !returnSubmitted;
  const removals = selectedCancelRemovals(cancelSelection);
  const selectedUnitCount = removals.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    setCancelSelection(buildInitialCancelSelection(editableLineItems));
  }, [details.id, editableLineItems.length]);

  useEffect(() => {
    if (!showCancel || removals.length === 0) {
      setEstimatedRefund(null);
      setEstimateError('');
      setEstimateLoading(false);
      return undefined;
    }

    let cancelled = false;
    setEstimateLoading(true);
    setEstimateError('');

    const timer = setTimeout(() => {
      calculateCancelItems(details.id, removals)
        .then((money) => {
          if (!cancelled) {
            setEstimatedRefund(money);
            setEstimateLoading(false);
          }
        })
        .catch((calcError) => {
          if (!cancelled) {
            setEstimatedRefund(null);
            setEstimateLoading(false);
            setEstimateError(
              calcError instanceof Error
                ? calcError.message
                : 'Unable to estimate refund.',
            );
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [details.id, showCancel, JSON.stringify(removals)]);

  if (!showCancel && !showReturn && !actionSuccess && !actionError) {
    return null;
  }

  /**
   * @param {string} lineItemId
   * @param {boolean} selected
   */
  function toggleCancelItem(lineItemId, selected) {
    setCancelSelection((prev) => {
      const current = prev[lineItemId];
      if (!current) {
        return prev;
      }

      return {
        ...prev,
        [lineItemId]: {...current, selected},
      };
    });
  }

  /**
   * @param {string} lineItemId
   * @param {number} quantity
   * @param {number} maxQuantity
   */
  function setCancelQuantity(lineItemId, quantity, maxQuantity) {
    const safeQty = Math.min(Math.max(1, Math.floor(quantity) || 1), maxQuantity);
    setCancelSelection((prev) => {
      const current = prev[lineItemId];
      if (!current) {
        return prev;
      }

      return {
        ...prev,
        [lineItemId]: {...current, quantity: safeQty, selected: true},
      };
    });
  }

  function selectAllCancelItems() {
    setCancelSelection((prev) => {
      /** @type {Record<string, {selected: boolean, quantity: number}>} */
      const next = {};
      for (const item of editableLineItems) {
        const id = item.lineItem?.id;
        if (!id) {
          continue;
        }
        next[id] = {
          selected: true,
          quantity: prev[id]?.quantity ?? item.quantity,
        };
      }
      return next;
    });
  }

  function clearCancelItems() {
    setCancelSelection((prev) => {
      /** @type {Record<string, {selected: boolean, quantity: number}>} */
      const next = {};
      for (const [id, value] of Object.entries(prev)) {
        next[id] = {...value, selected: false};
      }
      return next;
    });
  }

  async function submitCancelItems() {
    setBusyAction('cancel');
    setActionError('');
    setActionSuccess('');

    try {
      await requestOrderCancellation(details, removals);
      setCancelSubmitted(true);
      setActionSuccess(
        'Cancellation requested for the selected items. Shopify Admin will review the request.',
      );
      shopify.toast.show('Cancellation requested');
      onCompleted();
    } catch (runError) {
      const message = runError instanceof Error
        ? runError.message
        : 'Unable to complete this request.';
      setActionError(message);
      console.error(message);
    } finally {
      setBusyAction('');
    }
  }

  async function submitReturn() {
    setBusyAction('return');
    setActionError('');
    setActionSuccess('');

    try {
      await requestOrderReturn(details);
      setReturnSubmitted(true);
      setActionSuccess(
        'Return requested. The status walkthrough above updates after Admin reviews it.',
      );
      shopify.toast.show('Return requested');
      onCompleted();
    } catch (runError) {
      const message = runError instanceof Error
        ? runError.message
        : 'Unable to complete this request.';
      setActionError(message);
      console.error(message);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <s-section>
      <s-stack direction="block" gap="base">
        <s-heading>Order actions</s-heading>

        {actionSuccess ? (
          <s-banner tone="success" heading="Request submitted">
            {actionSuccess}
          </s-banner>
        ) : null}

        {actionError ? (
          <s-banner tone="critical" heading="Action failed">
            {actionError}
          </s-banner>
        ) : null}

        <s-stack direction="inline" gap="base">
          {showCancel ? (
            <>
              <s-button
                variant="secondary"
                tone="critical"
                commandFor="cancel-items-modal"
                command="--show"
                disabled={busyAction !== ''}
                accessibilityLabel="Cancel selected items"
              >
                Cancel items
              </s-button>
              <s-modal
                id="cancel-items-modal"
                heading="Cancel items"
                size="large"
              >
                <s-stack direction="block" gap="base">
                  <s-text>
                    Choose which unfulfilled items to cancel on order {details.name}.
                    Your request is sent to the store for review.
                  </s-text>

                  {editableLineItems.length > 1 ? (
                    <s-stack direction="inline" gap="base">
                      <s-button
                        variant="secondary"
                        onClick={selectAllCancelItems}
                        disabled={busyAction !== ''}
                      >
                        Select all
                      </s-button>
                      <s-button
                        variant="secondary"
                        onClick={clearCancelItems}
                        disabled={busyAction !== ''}
                      >
                        Clear
                      </s-button>
                    </s-stack>
                  ) : null}

                  {editableLineItems.map((item) => {
                    const lineId = item.lineItem.id;
                    const state = cancelSelection[lineId] ?? {
                      selected: false,
                      quantity: item.quantity,
                    };

                    return (
                      <s-stack
                        key={lineId}
                        direction="block"
                        gap="small"
                      >
                        <s-stack direction="inline" gap="base" alignItems="center">
                          {item.lineItem.image?.url ? (
                            <s-product-thumbnail
                              src={item.lineItem.image.url}
                              alt={item.lineItem.image.altText || item.lineItem.name}
                              size="small"
                              totalItems={item.quantity}
                            />
                          ) : null}
                          <s-stack direction="block" gap="small">
                            <s-checkbox
                              label={item.lineItem.name}
                              checked={state.selected}
                              disabled={busyAction !== ''}
                              onChange={(event) => {
                                const target = /** @type {HTMLInputElement} */ (event.currentTarget);
                                toggleCancelItem(lineId, Boolean(target.checked));
                              }}
                            />
                            <s-text color="subdued">
                              Up to {item.quantity} can be cancelled
                              {item.lineItem.currentTotalPrice
                                ? ` · ${formatMoney(item.lineItem.currentTotalPrice)}`
                                : ''}
                            </s-text>
                          </s-stack>
                        </s-stack>

                        {state.selected ? (
                          <s-number-field
                            label="Quantity to cancel"
                            min={1}
                            max={item.quantity}
                            step={1}
                            value={String(state.quantity)}
                            disabled={busyAction !== '' || item.quantity === 1}
                            onChange={(event) => {
                              const target = /** @type {HTMLInputElement} */ (event.currentTarget);
                              setCancelQuantity(lineId, Number(target.value), item.quantity);
                            }}
                          />
                        ) : null}
                      </s-stack>
                    );
                  })}

                  {ineligibleLineItems.length > 0 ? (
                    <s-text color="subdued">
                      Some items on this order can’t be cancelled (for example, already
                      fulfilled). Use Return after delivery when those items are eligible.
                    </s-text>
                  ) : null}

                  <s-stack direction="block" gap="small">
                    <s-text type="strong">Estimated refund</s-text>
                    {estimateLoading ? (
                      <s-text color="subdued">Calculating…</s-text>
                    ) : null}
                    {!estimateLoading && selectedUnitCount === 0 ? (
                      <s-text color="subdued">Select at least one item.</s-text>
                    ) : null}
                    {!estimateLoading && selectedUnitCount > 0 && estimatedRefund ? (
                      <s-text>{formatMoney(estimatedRefund)}</s-text>
                    ) : null}
                    {!estimateLoading && selectedUnitCount > 0 && !estimatedRefund && !estimateError ? (
                      <s-text color="subdued">Refund estimate unavailable.</s-text>
                    ) : null}
                    {estimateError ? (
                      <s-text color="subdued">{estimateError}</s-text>
                    ) : null}
                  </s-stack>
                </s-stack>

                <s-button
                  slot="primary-action"
                  variant="primary"
                  tone="critical"
                  loading={busyAction === 'cancel'}
                  disabled={busyAction !== '' || selectedUnitCount < 1}
                  commandFor="cancel-items-modal"
                  command="--hide"
                  onClick={() => {
                    submitCancelItems();
                  }}
                >
                  Request cancellation
                </s-button>
                <s-button
                  slot="secondary-actions"
                  variant="secondary"
                  commandFor="cancel-items-modal"
                  command="--hide"
                  disabled={busyAction !== ''}
                >
                  Keep items
                </s-button>
              </s-modal>
            </>
          ) : null}

          {showReturn ? (
            <>
              <s-button
                variant="secondary"
                commandFor="return-order-modal"
                command="--show"
                disabled={busyAction !== ''}
                accessibilityLabel="Return this order"
              >
                Return order
              </s-button>
              <s-modal
                id="return-order-modal"
                heading="Return this order?"
                size="small"
              >
                <s-stack direction="block" gap="base">
                  <s-text>
                    This requests a return for the returnable items on order {details.name}.
                    Shopify Admin will show the return as requested for merchant review.
                  </s-text>
                  <s-text color="subdued">
                    {actions.returnableItems.length} returnable item
                    {actions.returnableItems.length === 1 ? '' : 's'} will be included.
                  </s-text>
                </s-stack>
                <s-button
                  slot="primary-action"
                  variant="primary"
                  loading={busyAction === 'return'}
                  disabled={busyAction !== ''}
                  commandFor="return-order-modal"
                  command="--hide"
                  onClick={() => {
                    submitReturn();
                  }}
                >
                  Confirm return
                </s-button>
                <s-button
                  slot="secondary-actions"
                  variant="secondary"
                  commandFor="return-order-modal"
                  command="--hide"
                  disabled={busyAction !== ''}
                >
                  Keep order
                </s-button>
              </s-modal>
            </>
          ) : null}
        </s-stack>
      </s-stack>
    </s-section>
  );
}

/**
 * Shopify-native style return / cancel status walkthrough cards.
 * @param {{details: OrderDetails}} props
 */
function AccountStatusWalkthrough({details}) {
  const cards = buildAccountStatusCards(details);

  if (cards.length === 0) {
    return null;
  }

  return (
    <s-stack direction="block" gap="base">
      {cards.map((card) => (
        <AccountStatusCard key={card.id} card={card} />
      ))}
    </s-stack>
  );
}

/**
 * @param {{card: ReturnType<typeof buildAccountStatusCards>[number]}} props
 */
function AccountStatusCard({card}) {
  const showTimeline = card.steps.length > 1;
  /** @type {'return' | 'x-circle' | 'check-circle' | 'order'} */
  const cardIcon = card.icon;

  return (
    <s-section>
      <s-stack direction="block" gap="base">
        <s-stack direction="inline" gap="base" alignItems="start">
          {card.thumbnail.src ? (
            <s-product-thumbnail
              src={card.thumbnail.src}
              alt={card.thumbnail.alt}
              size="base"
              totalItems={card.thumbnail.totalItems}
            />
          ) : (
            <s-box
              inlineSize="64px"
              blockSize="64px"
              padding="small"
              borderRadius="base"
              background="subdued"
            >
              <s-icon type={cardIcon} />
            </s-box>
          )}

          <s-stack direction="block" gap="small">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-icon type={cardIcon} />
              <s-heading>{card.title}</s-heading>
            </s-stack>

            <s-text color="subdued">{card.body}</s-text>

            {!showTimeline && card.date ? (
              <s-text color="subdued">{card.date}</s-text>
            ) : null}
          </s-stack>
        </s-stack>

        {showTimeline ? (
          <s-stack direction="block" gap="small">
            {card.steps.map((step, index) => (
              <s-stack
                key={`${card.id}-step-${index}`}
                direction="inline"
                gap="base"
                alignItems="start"
              >
                <s-stack direction="block" gap="none" alignItems="center">
                  <s-icon
                    type={step.current ? cardIcon : 'bullet'}
                    tone={step.current ? undefined : 'neutral'}
                  />
                  {index < card.steps.length - 1 ? (
                    <s-box
                      inlineSize="1px"
                      blockSize="20px"
                      background="subdued"
                    />
                  ) : null}
                </s-stack>
                <s-stack direction="block" gap="none">
                  {step.current ? (
                    <s-text type="strong">{step.label}</s-text>
                  ) : (
                    <s-text color="subdued">{step.label}</s-text>
                  )}
                  {step.date ? (
                    <s-text color="subdued">{step.date}</s-text>
                  ) : null}
                </s-stack>
              </s-stack>
            ))}
          </s-stack>
        ) : null}
      </s-stack>
    </s-section>
  );
}

/**
 * Compact product row used inside shipment / unfulfilled blocks.
 * @param {{product: {id: string, name: string, image: import('./order-summary').OrderImage | null, quantity: number}}} props
 */
function ShipmentProductRow({product}) {
  return (
    <s-stack direction="inline" gap="base" alignItems="center">
      {product.image?.url ? (
        <s-product-thumbnail
          src={product.image.url}
          alt={product.image.altText || product.name}
          size="small"
          totalItems={product.quantity}
        />
      ) : (
        <s-box
          inlineSize="40px"
          blockSize="40px"
          padding="small"
          borderRadius="base"
          background="subdued"
        >
          <s-icon type="image" />
        </s-box>
      )}
      <s-stack direction="block" gap="none">
        <s-text type="strong">{product.name}</s-text>
        <s-text color="subdued">{`Quantity ${product.quantity}`}</s-text>
      </s-stack>
    </s-stack>
  );
}

/**
 * Items still waiting to ship on a partially fulfilled order.
 * @param {{products: Array<{id: string, name: string, image: import('./order-summary').OrderImage | null, quantity: number}>}} props
 */
function UnfulfilledRemainderSection({products}) {
  if (products.length === 0) {
    return null;
  }

  return (
    <s-section>
      <s-stack direction="block" gap="base">
        <s-heading>Still processing</s-heading>
        <StatusBadgeRow fulfillmentStatus="Unfulfilled" deliveryStatus="" />
        <s-text color="subdued">
          These items have not shipped yet. You can cancel eligible unfulfilled
          items from Order actions when available.
        </s-text>
        {products.map((product) => (
          <ShipmentProductRow key={`unfulfilled-${product.id}`} product={product} />
        ))}
      </s-stack>
    </s-section>
  );
}

/**
 * @param {{details: OrderDetails}} props
 */
function FulfillmentCard({details}) {
  // Prefer order-level status for Unfulfilled; ignore cancelled/stale fulfillments.
  const fulfillments = isAwaitingFulfillment(details)
    ? []
    : activeFulfillments(details);
  const remainder = unfulfilledRemainderLines(details);
  const multiBlock = fulfillments.length > 1 || remainder.length > 0;
  const fulfillmentStatus = formatOrderFulfillmentStatus(details.fulfillmentStatus);
  const deliveryStatus = orderDeliveryStatus(details);
  const primaryHeading = orderPrimaryHeading(details);

  if (fulfillments.length === 0) {
    return (
      <s-section>
        <s-stack direction="block" gap="base">
          <s-heading>{primaryHeading}</s-heading>
          <StatusBadgeRow
            fulfillmentStatus={fulfillmentStatus}
            deliveryStatus=""
          />
          <s-text color="subdued">
            No shipment has been created for this order.
          </s-text>
        </s-stack>
      </s-section>
    );
  }

  return (
    <s-stack direction="block" gap="base">
      <s-section>
        <s-stack direction="block" gap="base">
          <s-heading>{primaryHeading}</s-heading>
          <StatusBadgeRow
            fulfillmentStatus={fulfillmentStatus}
            deliveryStatus={deliveryStatus}
          />
        </s-stack>
      </s-section>

      {fulfillments.map((fulfillment) => (
        <FulfillmentSection
          key={fulfillment.id}
          fulfillment={fulfillment}
          showHeading={multiBlock}
          showDeliveryBadge={multiBlock}
        />
      ))}

      <UnfulfilledRemainderSection products={remainder} />
    </s-stack>
  );
}

/**
 * Mirrors Shopify Admin: Fulfillment status and Delivery status as separate values.
 * @param {{fulfillmentStatus: string, deliveryStatus: string}} props
 */
function StatusBadgeRow({fulfillmentStatus, deliveryStatus}) {
  if (!fulfillmentStatus && !deliveryStatus) {
    return null;
  }

  return (
    <s-stack direction="block" gap="small">
      {fulfillmentStatus ? (
        <s-stack direction="inline" gap="small" alignItems="center">
          <s-text color="subdued">Fulfillment status</s-text>
          <s-badge>{fulfillmentStatus}</s-badge>
        </s-stack>
      ) : null}
      {deliveryStatus ? (
        <s-stack direction="inline" gap="small" alignItems="center">
          <s-text color="subdued">Delivery status</s-text>
          <s-badge>{deliveryStatus}</s-badge>
        </s-stack>
      ) : null}
    </s-stack>
  );
}

/**
 * @param {{fulfillment: OrderFulfillment, showHeading: boolean, showDeliveryBadge: boolean}} props
 */
function FulfillmentSection({fulfillment, showHeading, showDeliveryBadge}) {
  const events = [...(fulfillment.events?.nodes ?? [])].sort(
    (left, right) => new Date(right.happenedAt).getTime() - new Date(left.happenedAt).getTime(),
  );
  const tracking = (fulfillment.trackingInformation ?? []).filter(
    (item) => item.company || item.number || item.url,
  );
  const products = fulfillmentProductRows(fulfillment);
  const shipmentStatus = formatDeliveryStatus(fulfillment);
  const deliveredAt = deliveryEventAt(fulfillment);
  const hasDetails = Boolean(
    deliveredAt
    || fulfillment.estimatedDeliveryAt
    || tracking.length
    || events.length
    || products.length
    || (showHeading && shipmentStatus)
    || (fulfillment.createdAt && fulfillment.latestShipmentStatus !== 'DELIVERED'),
  );

  if (!hasDetails && !showHeading) {
    return null;
  }

  return (
    <s-section>
      <s-stack direction="block" gap="small">
        {showHeading ? <s-heading>{fulfillmentHeading(fulfillment)}</s-heading> : null}

        {showDeliveryBadge && shipmentStatus ? (
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-text color="subdued">Delivery status</s-text>
            <s-badge>{shipmentStatus}</s-badge>
          </s-stack>
        ) : null}

        {products.map((product) => (
          <ShipmentProductRow
            key={`${fulfillment.id}-${product.id}`}
            product={product}
          />
        ))}

        {deliveredAt ? (
          <s-text color="subdued">{formatDateTime(deliveredAt)}</s-text>
        ) : null}

        {!deliveredAt
          && fulfillment.latestShipmentStatus
          && fulfillment.latestShipmentStatus !== 'DELIVERED'
          && fulfillment.createdAt ? (
          <s-text color="subdued">
            Shipment created {formatDateTime(fulfillment.createdAt)}
          </s-text>
        ) : null}

        {fulfillment.estimatedDeliveryAt ? (
          <s-text color="subdued">
            Estimated delivery {formatDateTime(fulfillment.estimatedDeliveryAt)}
          </s-text>
        ) : null}

        {tracking.map((item, index) => (
          <s-stack key={`${item.number ?? 'tracking'}-${index}`} direction="block" gap="small">
            {item.company ? <DetailRow label="Carrier" value={item.company} /> : null}
            {item.number ? <DetailRow label="Tracking number" value={item.number} /> : null}
            {item.url ? (
              <DetailRow label="Tracking">
                <s-link href={item.url} target="_blank">
                  Track shipment
                </s-link>
              </DetailRow>
            ) : null}
          </s-stack>
        ))}

        {events.slice(0, 5).map((event) => (
          <DetailRow
            key={event.id}
            label={humanizeStatus(event.status)}
            value={formatDateTime(event.happenedAt)}
          />
        ))}
      </s-stack>
    </s-section>
  );
}

/**
 * @param {{lines?: OrderLine[], fallbackLines: any[], details: OrderDetails | null}} props
 */
function ProductCard({lines, fallbackLines, details}) {
  const products = lines?.length
    ? lines.map(normalizeOrderLine)
    : fallbackLines.map(normalizeExtensionLine);

  return (
    <s-section>
      <s-stack direction="block" gap="base">
        {products.length === 0 ? (
          <s-text>No product details available.</s-text>
        ) : products.map((product) => (
          <ProductRow key={product.id} product={product} />
        ))}

        {details ? <PriceSummary details={details} /> : null}
      </s-stack>
    </s-section>
  );
}

/**
 * @param {OrderLine} line
 */
function normalizeOrderLine(line) {
  const variant = line.variantTitle && line.variantTitle !== 'Default Title'
    ? line.variantTitle
    : line.presentmentTitle;

  return {
    id: line.id,
    name: line.name,
    variant: variant && variant !== line.name ? variant : '',
    sku: line.sku ?? '',
    quantity: line.quantity,
    image: line.image,
    total: line.currentTotalPrice,
  };
}

/**
 * @param {any} line
 */
function normalizeExtensionLine(line) {
  const selected = line.merchandise?.selectedOptions ?? [];
  const optionValues = [];

  for (const option of selected) {
    if (option?.value && option.value !== 'Default Title') {
      optionValues.push(option.value);
    }
  }

  const options = optionValues.join(' / ');

  return {
    id: line.id,
    name: line.merchandise?.title || 'Product',
    variant: line.merchandise?.subtitle || options,
    sku: line.merchandise?.sku ?? '',
    quantity: line.quantity,
    image: line.merchandise?.image ?? null,
    total: line.cost?.totalAmount
      ? {
        amount: String(line.cost.totalAmount.amount),
        currencyCode: line.cost.totalAmount.currencyCode,
      }
      : null,
  };
}

/**
 * @param {{product: {id: string, name: string, variant: string, sku: string, quantity: number, image: {url: string, altText?: string | null} | null, total: import('./order-summary').Money | null}}} props
 */
function ProductRow({product}) {
  return (
    <s-grid
      gridTemplateColumns="64px minmax(0, 1fr) auto"
      gap="base"
      alignItems="center"
      inlineSize="100%"
    >
      {product.image?.url ? (
        <s-image
          src={product.image.url}
          alt={product.image.altText || product.name}
          inlineSize="fill"
          aspectRatio="1"
          objectFit="cover"
          borderRadius="base"
        />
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
      <s-stack direction="block" gap="small">
        <s-text type="strong">{product.name}</s-text>
        {product.variant ? <s-text color="subdued">{product.variant}</s-text> : null}
        {product.sku ? <s-text color="subdued">{`SKU ${product.sku}`}</s-text> : null}
        <s-text color="subdued">{`Quantity ${product.quantity}`}</s-text>
      </s-stack>
      {product.total ? <s-text>{formatMoney(product.total)}</s-text> : <s-text />}
    </s-grid>
  );
}

/**
 * @param {{details: OrderDetails}} props
 */
function PriceSummary({details}) {
  const discount = sumDiscounts(
    (details.lineItems?.nodes ?? []).map((line) => line.totalDiscount).filter(Boolean),
  );

  return (
    <s-stack direction="block" gap="small">
      <s-divider />
      <MoneyRow label="Subtotal" value={formatMoney(details.subtotal)} />
      {discount ? <MoneyRow label="Discounts" value={formatMoney(discount)} /> : null}
      <MoneyRow label="Shipping" value={formatShippingAmount(details.totalShipping)} />
      {details.totalTax ? <MoneyRow label="Tax" value={formatMoney(details.totalTax)} /> : null}
      {hasPositiveAmount(details.totalDuties) ? (
        <MoneyRow label="Duties" value={formatMoney(details.totalDuties)} />
      ) : null}
      {hasPositiveAmount(details.totalTip) ? (
        <MoneyRow label="Tip" value={formatMoney(details.totalTip)} />
      ) : null}
      {hasPositiveAmount(details.totalRefunded) ? (
        <MoneyRow label="Refunded" value={formatMoney(details.totalRefunded)} />
      ) : null}
      <s-divider />
      <MoneyRow
        label="Total"
        value={`${details.totalPrice.currencyCode} ${formatMoney(details.totalPrice)}`}
        emphasis
      />
    </s-stack>
  );
}

/**
 * @param {{label: string, value: string, emphasis?: boolean}} props
 */
function MoneyRow({label, value, emphasis = false}) {
  if (!value) {
    return null;
  }

  return (
    <s-grid
      gridTemplateColumns="minmax(0, 1fr) auto"
      gap="base"
      alignItems="center"
      inlineSize="100%"
      accessibilityLabel={`${label} ${value}`}
    >
      <s-text type={emphasis ? 'strong' : 'generic'}>{label}</s-text>
      <s-text type={emphasis ? 'strong' : 'generic'}>{value}</s-text>
    </s-grid>
  );
}

/**
 * @param {{details: OrderDetails, accountEmail: string | undefined, extensionAddress: any}} props
 */
function CustomerCard({details, accountEmail, extensionAddress}) {
  const email = details.email || accountEmail || '';
  const orderAddress = addressLines(details.shippingAddress);
  const address = orderAddress.length
    ? orderAddress
    : addressLines(normalizeExtensionAddress(extensionAddress));
  const payment = paymentSummary(details);
  const rows = [
    email ? 'contact' : '',
    address.length > 0 ? 'ship' : '',
    payment.method || payment.detail ? 'payment' : '',
  ].filter(Boolean);

  if (rows.length === 0) {
    return null;
  }

  return (
    <s-section>
      <s-stack direction="block" gap="base">
        {email ? (
          <InfoBlock icon="email" label="Contact">
            <s-text>{email}</s-text>
          </InfoBlock>
        ) : null}
        {email && rows.length > 1 ? <s-divider /> : null}
        {address.length > 0 ? (
          <InfoBlock icon="location" label="Ship to">
            {address.map((line, index) => (
              <s-text key={`${line}-${index}`} type={index === 0 ? 'strong' : 'generic'}>
                {line}
              </s-text>
            ))}
          </InfoBlock>
        ) : null}
        {address.length > 0 && (payment.method || payment.detail) ? <s-divider /> : null}
        {payment.method || payment.detail ? (
          <InfoBlock icon="credit-card" label="Payment">
            {payment.method ? <s-text type="strong">{payment.method}</s-text> : null}
            {payment.detail ? <s-text color="subdued">{payment.detail}</s-text> : null}
          </InfoBlock>
        ) : null}
      </s-stack>
    </s-section>
  );
}

/**
 * @param {any} address
 */
function normalizeExtensionAddress(address) {
  if (!address) {
    return null;
  }

  return {
    name: address.name,
    company: address.company,
    address1: address.address1,
    address2: address.address2,
    city: address.city,
    province: address.provinceCode,
    zip: address.zip,
    country: address.countryCode,
    phoneNumber: address.phone,
  };
}

/**
 * @param {OrderDetails} details
 * @returns {{method: string, detail: string}}
 */
function paymentSummary(details) {
  const transaction = selectPaymentTransaction(details.transactions ?? []);
  const method = transaction?.paymentDetails?.cardBrand
    ? humanizeStatus(transaction.paymentDetails.cardBrand)
    : (transaction?.typeDetails?.name || '');
  const status = humanizeStatus(
    details.paymentInformation?.paymentStatus || details.financialStatus,
  );
  const amount = transaction?.transactionAmount?.presentmentMoney
    || details.paymentInformation?.totalPaidAmount;
  const when = transaction?.processedAt || details.processedAt;
  const detail = [
    formatMoney(amount),
    when ? formatDate(when) : '',
    status && status !== method ? status : '',
  ].filter(Boolean).join(' · ');

  return {
    method: method || (!detail ? status : ''),
    detail,
  };
}

/**
 * @param {OrderTransaction[]} transactions
 * @returns {OrderTransaction | undefined}
 */
function selectPaymentTransaction(transactions) {
  const payments = transactions.filter((transaction) => {
    const kind = transaction.kind?.toUpperCase();
    const status = transaction.status?.toUpperCase();

    return (kind === 'SALE' || kind === 'CAPTURE') && status === 'SUCCESS';
  });

  return payments.sort((left, right) => {
    const leftTime = new Date(left.processedAt || 0).getTime();
    const rightTime = new Date(right.processedAt || 0).getTime();
    return rightTime - leftTime;
  })[0];
}

/**
 * Icon, label, and value in the order used by the native customer card.
 * @param {{icon: 'email' | 'location' | 'credit-card', label: string, children: import('preact').ComponentChildren}} props
 */
function InfoBlock({icon, label, children}) {
  return (
    <s-grid
      gridTemplateColumns="20px minmax(5.5rem, auto) minmax(0, 1fr)"
      gap="base"
      alignItems="start"
      inlineSize="100%"
      accessibilityLabel={label}
    >
      <s-icon type={icon} tone="neutral" />
      <s-text color="subdued">{label}</s-text>
      <s-stack direction="block" gap="none">
        {children}
      </s-stack>
    </s-grid>
  );
}

/**
 * @param {{label: string, value?: string, children?: import('preact').ComponentChildren}} props
 */
function DetailRow({label, value, children}) {
  return (
    <s-grid
      gridTemplateColumns="minmax(7rem, auto) minmax(0, 1fr)"
      gap="base"
      alignItems="start"
      inlineSize="100%"
      accessibilityLabel={value ? `${label} ${value}` : label}
    >
      <s-text color="subdued">{label}</s-text>
      <s-stack direction="block" gap="none">
        {value ? <s-text>{value}</s-text> : children}
      </s-stack>
    </s-grid>
  );
}
