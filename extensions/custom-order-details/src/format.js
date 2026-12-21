/** @typedef {import('./order-summary').Money} Money */
/** @typedef {import('./order-summary').OrderFulfillment} OrderFulfillment */
/** @typedef {import('./order-summary').OrderDetails} OrderDetails */

/** @type {Record<string, string>} */
const SHIPMENT_LABELS = {
  DELIVERED: 'Delivered',
  OUT_FOR_DELIVERY: 'Out for delivery',
  IN_TRANSIT: 'In transit',
  ATTEMPTED_DELIVERY: 'Attempted delivery',
  READY_FOR_PICKUP: 'Ready for pickup',
  PICKED_UP: 'Picked up',
  CONFIRMED: 'Confirmed',
  LABEL_PURCHASED: 'Label purchased',
  LABEL_PRINTED: 'Label printed',
  CARRIER_PICKED_UP: 'Carrier picked up',
  DELAYED: 'Delayed',
  FAILURE: 'Failure',
};

/** @type {Record<string, string>} */
const ORDER_FULFILLMENT_LABELS = {
  FULFILLED: 'Fulfilled',
  PARTIALLY_FULFILLED: 'Partially fulfilled',
  UNFULFILLED: 'Unfulfilled',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  SCHEDULED: 'Scheduled',
  RESTOCKED: 'Restocked',
  PENDING_FULFILLMENT: 'Pending fulfillment',
  OPEN: 'Open',
};

/** @type {Record<string, string>} */
const FULFILLMENT_STATUS_LABELS = {
  SUCCESS: 'Fulfilled',
  FAILURE: 'Failed',
  CANCELLED: 'Cancelled',
  ERROR: 'Error',
  PENDING: 'Pending',
  OPEN: 'Open',
};

/**
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function humanizeStatus(value) {
  if (!value) {
    return '';
  }

  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function formatDate(value) {
  if (!value) {
    return '';
  }

  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function formatDateTime(value) {
  if (!value) {
    return '';
  }

  const date = new Date(value);

  return `${date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })} at ${date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

/**
 * @param {Money | null | undefined} money
 * @returns {string}
 */
export function formatMoney(money) {
  if (!money?.currencyCode || money.amount == null || money.amount === '') {
    return '';
  }

  const amount = Number(money.amount);

  if (Number.isNaN(amount)) {
    return `${money.amount} ${money.currencyCode}`;
  }

  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: money.currencyCode,
  }).format(amount);
}

/**
 * @param {Money | null | undefined} money
 * @returns {boolean}
 */
export function hasPositiveAmount(money) {
  if (!money) {
    return false;
  }

  return Number(money.amount) > 0;
}

/**
 * @param {Money | null | undefined} money
 * @returns {string}
 */
export function formatShippingAmount(money) {
  if (!money) {
    return '';
  }

  if (Number(money.amount) === 0) {
    return 'Free';
  }

  return formatMoney(money);
}

/**
 * Order-level fulfillment status, matching Shopify Admin wording.
 * @param {string | null | undefined} status
 * @returns {string}
 */
export function formatOrderFulfillmentStatus(status) {
  if (!status) {
    return '';
  }

  return ORDER_FULFILLMENT_LABELS[status] || humanizeStatus(status);
}

/**
 * Delivery / shipment status from a fulfillment.
 * Empty when Shopify has not reported a shipment status yet.
 * @param {OrderFulfillment | null | undefined} fulfillment
 * @returns {string}
 */
export function formatDeliveryStatus(fulfillment) {
  const shipment = fulfillment?.latestShipmentStatus;

  if (!shipment) {
    return '';
  }

  return SHIPMENT_LABELS[shipment] || humanizeStatus(shipment);
}

/**
 * Individual fulfillment record status.
 * @param {string | null | undefined} status
 * @returns {string}
 */
export function formatFulfillmentRecordStatus(status) {
  if (!status) {
    return '';
  }

  return FULFILLMENT_STATUS_LABELS[status] || humanizeStatus(status);
}

/**
 * @param {OrderFulfillment} fulfillment
 * @returns {string | null}
 */
export function deliveryEventAt(fulfillment) {
  if (fulfillment.latestShipmentStatus !== 'DELIVERED') {
    return null;
  }

  return fulfillment.events?.nodes?.find(
    (event) => event.status === 'DELIVERED',
  )?.happenedAt ?? null;
}

/**
 * Card heading prefers delivery when Shopify reports it.
 * Otherwise it uses the fulfillment record status.
 * @param {OrderFulfillment} fulfillment
 * @returns {string}
 */
export function fulfillmentHeading(fulfillment) {
  const delivery = formatDeliveryStatus(fulfillment);

  if (delivery) {
    const deliveredAt = deliveryEventAt(fulfillment);
    return deliveredAt ? `${delivery} ${formatDate(deliveredAt)}` : delivery;
  }

  const recordStatus = formatFulfillmentRecordStatus(fulfillment.status);

  if (recordStatus === 'Fulfilled' && fulfillment.createdAt) {
    return `Fulfilled ${formatDate(fulfillment.createdAt)}`;
  }

  return recordStatus || 'Processing';
}

/**
 * Order-level statuses where Shopify Admin does not show a Delivery status yet.
 * Keeps our UI from saying "Delivered" while the order is still Unfulfilled.
 */
const NO_DELIVERY_STATUS = new Set([
  'UNFULFILLED',
  'RESTOCKED',
  'PENDING_FULFILLMENT',
  'SCHEDULED',
  'ON_HOLD',
]);

/**
 * Fulfillment records that should not drive Delivery status or shipment UI.
 */
const INACTIVE_FULFILLMENT = new Set([
  'CANCELLED',
  'FAILURE',
  'ERROR',
]);

/**
 * Active (usable) fulfillments for delivery UI.
 * Cancels/failed records are ignored so they cannot invent a Delivered state.
 * @param {OrderDetails} details
 * @returns {OrderFulfillment[]}
 */
export function activeFulfillments(details) {
  return (details.fulfillments?.nodes ?? []).filter((item) => {
    const status = (item.status || '').toUpperCase();
    return !INACTIVE_FULFILLMENT.has(status);
  });
}

/**
 * Whether this order is still waiting to be fulfilled (Admin: Unfulfilled / similar).
 * @param {OrderDetails} details
 * @returns {boolean}
 */
export function isAwaitingFulfillment(details) {
  const status = (details.fulfillmentStatus || '').toUpperCase();
  return !status || NO_DELIVERY_STATUS.has(status);
}

/**
 * @param {OrderDetails} details
 * @returns {string}
 */
export function orderStatusHeading(details) {
  if (details.cancelledAt) {
    return `Cancelled ${formatDate(details.cancelledAt)}`;
  }

  const returns = details.returns?.nodes ?? [];
  const statuses = returns.map((item) => item.status);

  if (statuses.includes('CLOSED')) {
    return 'Returned';
  }

  if (statuses.includes('OPEN') || statuses.includes('REQUESTED')) {
    return 'Return in progress';
  }

  return formatOrderFulfillmentStatus(details.fulfillmentStatus) || 'Confirmed';
}

/**
 * Card heading: delivery date when Admin would show Delivery status;
 * otherwise order-level fulfillment wording (e.g. Unfulfilled).
 * For mixed/partial shipments, prefer the aggregate label so the top heading
 * does not look fully Delivered when only the first shipment was.
 * @param {OrderDetails} details
 * @returns {string}
 */
export function orderPrimaryHeading(details) {
  const delivery = orderDeliveryStatus(details);
  const fulfillments = activeFulfillments(details);
  const orderFulfillment = (details.fulfillmentStatus || '').toUpperCase();
  const hasRemainder = unfulfilledRemainderLines(details).length > 0;

  if (
    delivery === 'Partially delivered'
    || orderFulfillment === 'PARTIALLY_FULFILLED'
    || (hasRemainder && fulfillments.length > 0)
  ) {
    return delivery === 'Partially delivered'
      ? 'Partially delivered'
      : formatOrderFulfillmentStatus(details.fulfillmentStatus) || 'Partially fulfilled';
  }

  if (delivery && fulfillments[0]) {
    return fulfillmentHeading(fulfillments[0]);
  }

  return orderStatusHeading(details);
}

/**
 * Products included in one fulfillment/shipment.
 * @param {OrderFulfillment} fulfillment
 * @returns {Array<{id: string, name: string, image: import('./order-summary').OrderImage | null, quantity: number}>}
 */
export function fulfillmentProductRows(fulfillment) {
  /** @type {Array<{id: string, name: string, image: import('./order-summary').OrderImage | null, quantity: number}>} */
  const rows = [];

  for (const node of fulfillment.fulfillmentLineItems?.nodes ?? []) {
    if (!node?.lineItem?.id) {
      continue;
    }

    const quantity = Number(node.quantity) || 0;
    if (quantity < 1) {
      continue;
    }

    rows.push({
      id: node.lineItem.id,
      name: node.lineItem.name,
      image: node.lineItem.image ?? null,
      quantity,
    });
  }

  return rows;
}

/**
 * Order line units that are not yet covered by an active fulfillment.
 * Used for the "Still processing" block on partially fulfilled orders.
 * @param {OrderDetails} details
 * @returns {Array<{id: string, name: string, image: import('./order-summary').OrderImage | null, quantity: number}>}
 */
export function unfulfilledRemainderLines(details) {
  /** @type {Map<string, number>} */
  const fulfilledByLineId = new Map();

  for (const fulfillment of activeFulfillments(details)) {
    for (const node of fulfillment.fulfillmentLineItems?.nodes ?? []) {
      const lineId = node?.lineItem?.id;
      if (!lineId) {
        continue;
      }

      const qty = Number(node.quantity) || 0;
      fulfilledByLineId.set(lineId, (fulfilledByLineId.get(lineId) || 0) + qty);
    }
  }

  /** @type {Array<{id: string, name: string, image: import('./order-summary').OrderImage | null, quantity: number}>} */
  const rows = [];

  for (const line of details.lineItems?.nodes ?? []) {
    if (!line?.id) {
      continue;
    }

    const ordered = Number(line.quantity) || 0;
    const fulfilled = fulfilledByLineId.get(line.id) || 0;
    const remaining = Math.max(0, ordered - fulfilled);

    if (remaining < 1) {
      continue;
    }

    rows.push({
      id: line.id,
      name: line.name,
      image: line.image ?? null,
      quantity: remaining,
    });
  }

  return rows;
}

/**
 * Aggregate delivery status across active fulfillments for the order.
 * Matches Shopify Admin: blank while the order itself is still Unfulfilled.
 * @param {OrderDetails} details
 * @returns {string}
 */
export function orderDeliveryStatus(details) {
  // Trust order-level fulfillment status first — never show Delivered on Unfulfilled.
  if (isAwaitingFulfillment(details)) {
    return '';
  }

  const fulfillments = activeFulfillments(details);

  if (fulfillments.length === 0) {
    return '';
  }

  /** @type {string[]} */
  const shipmentStatuses = [];

  for (const item of fulfillments) {
    if (item.latestShipmentStatus) {
      shipmentStatuses.push(item.latestShipmentStatus);
    }
  }

  if (shipmentStatuses.length === 0) {
    return '';
  }

  if (shipmentStatuses.every((status) => status === 'DELIVERED')) {
    return 'Delivered';
  }

  if (shipmentStatuses.some((status) => status === 'DELIVERED')) {
    return 'Partially delivered';
  }

  if (shipmentStatuses.some((status) => status === 'OUT_FOR_DELIVERY')) {
    return 'Out for delivery';
  }

  if (shipmentStatuses.some((status) => status === 'IN_TRANSIT')) {
    return 'In transit';
  }

  const firstStatus = shipmentStatuses[0];
  return SHIPMENT_LABELS[firstStatus] || humanizeStatus(firstStatus);
}

/**
 * @param {Array<Money | null | undefined>} discounts
 * @returns {Money | null}
 */
export function sumDiscounts(discounts) {
  /** @type {Money[]} */
  const amounts = [];

  for (const money of discounts) {
    if (money && Number(money.amount) > 0) {
      amounts.push(money);
    }
  }

  if (amounts.length === 0) {
    return null;
  }

  const total = amounts.reduce((sum, money) => sum + Number(money.amount), 0);

  return {
    amount: String(total),
    currencyCode: amounts[0].currencyCode,
  };
}

/**
 * @param {{storefrontUrl?: string, myshopifyDomain?: string} | null | undefined} shop
 * @param {Array<{variantId?: string | null, quantity?: number}> | null | undefined} lineItems
 * @returns {string}
 */
export function buyAgainUrl(shop, lineItems) {
  const variants = (lineItems ?? [])
    .map((item) => {
      const id = item.variantId?.split('/').pop();

      if (!id || !item.quantity) {
        return '';
      }

      return `${id}:${item.quantity}`;
    })
    .filter(Boolean);

  if (variants.length === 0) {
    return '';
  }

  const origin = shop?.storefrontUrl?.replace(/\/$/, '')
    || (shop?.myshopifyDomain ? `https://${shop.myshopifyDomain}` : '');

  if (!origin) {
    return '';
  }

  return `${origin}/cart/${variants.join(',')}`;
}

/**
 * @param {any} address
 * @returns {string[]}
 */
export function addressLines(address) {
  if (!address) {
    return [];
  }

  const locality = [address.city, address.province, address.zip]
    .filter((part) => part && part.trim())
    .join(', ');

  return [
    address.name,
    address.company,
    address.address1,
    address.address2,
    locality,
    address.country,
    address.phoneNumber,
  ].filter((line) => typeof line === 'string' && line.trim());
}
