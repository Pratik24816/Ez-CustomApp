import {customerAccountGraphQL} from './customer-account-api';
import {orderDeliveryStatus} from './format';

/** @typedef {import('./order-summary').OrderDetails} OrderDetails */
/** @typedef {import('./order-summary').EditableLineItem} EditableLineItem */
/** @typedef {import('./order-summary').Money} Money */

/**
 * @typedef {{lineItemId: string, quantity: number}} CancelRemoval
 */

/**
 * Visibility rules for Cancel items and Return (Shopify self-serve model).
 * Cancel items: only when Shopify exposes editable (unfulfilled) line units.
 * Return: only after Delivery is Delivered and Shopify marks items returnable.
 * @param {OrderDetails} details
 */
export function getOrderActions(details) {
  const cancelled = Boolean(details.cancelledAt);
  const delivery = orderDeliveryStatus(details);
  const returns = details.returns?.nodes ?? [];
  const hasOpenReturn = returns.some((item) => {
    const status = item.status?.toUpperCase();
    return status === 'OPEN' || status === 'REQUESTED';
  });
  const hasPendingCancelRequest = (details.requestedOrderEdits?.nodes ?? []).some(
    (item) => (item.status || '').toUpperCase() === 'REQUESTED',
  );
  const editableLineItems = details.requestedEditInformation?.editableLineItems?.nodes ?? [];
  const ineligibleLineItems = details.requestedEditInformation?.ineligibleLineItems?.nodes ?? [];
  const hasEditableLineItems = Boolean(
    details.requestedEditInformation?.hasEditableLineItems
    && editableLineItems.some((item) => item.quantity > 0 && item.lineItem?.id),
  );
  const returnableItems = details.returnInformation?.returnableLineItems?.nodes ?? [];
  const hasReturnableItems = returnableItems.some((item) => item.quantity > 0);

  const canCancel =
    !cancelled
    && hasEditableLineItems
    && !hasOpenReturn
    && !hasPendingCancelRequest;

  const canReturn =
    !cancelled
    && delivery === 'Delivered'
    && hasReturnableItems
    && !hasOpenReturn;

  return {
    canCancel,
    canReturn,
    hasOpenReturn,
    hasPendingCancelRequest,
    editableLineItems,
    ineligibleLineItems,
    returnableItems,
  };
}

/**
 * Ensures each removal is within Shopify's editable quantity for that line.
 * @param {OrderDetails} details
 * @param {CancelRemoval[]} removals
 * @returns {CancelRemoval[]}
 */
export function validateCancelRemovals(details, removals) {
  const editableById = new Map(
    (details.requestedEditInformation?.editableLineItems?.nodes ?? [])
      .filter((item) => item.lineItem?.id && item.quantity > 0)
      .map((item) => [item.lineItem.id, item.quantity]),
  );

  /** @type {CancelRemoval[]} */
  const cleaned = [];

  for (const removal of removals) {
    const maxQty = editableById.get(removal.lineItemId);
    if (!maxQty) {
      throw new Error('One or more selected items can no longer be cancelled.');
    }

    const quantity = Math.floor(Number(removal.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) {
      throw new Error('Cancel quantity must be at least 1.');
    }

    if (quantity > maxQty) {
      throw new Error('Cancel quantity exceeds the cancellable amount for an item.');
    }

    cleaned.push({lineItemId: removal.lineItemId, quantity});
  }

  if (cleaned.length === 0) {
    throw new Error('Select at least one item to cancel.');
  }

  return cleaned;
}

/**
 * Previews the financial outcome of a cancel-items request (Shopify estimated refund).
 * @param {string} orderId
 * @param {CancelRemoval[]} removals
 * @returns {Promise<Money | null>}
 */
export async function calculateCancelItems(orderId, removals) {
  if (!orderId || removals.length === 0) {
    return null;
  }

  const query = `
    query CalculateCancelItems($input: CalculateRequestedOrderEditInput!) {
      requestedOrderEditCalculate(input: $input) {
        financialSummary {
          editTotalSet {
            presentmentMoney { amount currencyCode }
          }
        }
      }
    }
  `;

  const data = await customerAccountGraphQL(query, {
    input: {
      orderId,
      lineItems: {removals},
    },
  });

  return data.requestedOrderEditCalculate?.financialSummary?.editTotalSet?.presentmentMoney
    ?? null;
}

/**
 * Requests cancellation of the selected unfulfilled line units.
 * Creates a RequestedOrderEdit in Shopify Admin for merchant review.
 * @param {OrderDetails} details
 * @param {CancelRemoval[]} selectedRemovals
 */
export async function requestOrderCancellation(details, selectedRemovals) {
  const removals = validateCancelRemovals(details, selectedRemovals);

  const mutation = `
    mutation RequestOrderCancel($orderId: ID!, $lineItems: RequestedOrderEditLineItemsInput!) {
      orderRequestEdit(orderId: $orderId, lineItems: $lineItems) {
        requestedOrderEdit {
          id
          status
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `;

  const data = await customerAccountGraphQL(mutation, {
    orderId: details.id,
    lineItems: {removals},
  });

  const payload = data.orderRequestEdit;
  const userError = payload?.userErrors?.[0];

  if (userError?.message) {
    throw new Error(userError.message);
  }

  if (!payload?.requestedOrderEdit?.id) {
    throw new Error('Shopify did not accept the cancellation request.');
  }

  return payload.requestedOrderEdit;
}

/**
 * Requests a return through Shopify Customer Account API.
 * This creates a return with status REQUESTED on that order in Admin.
 * @param {OrderDetails} details
 */
export async function requestOrderReturn(details) {
  const returnableItems = details.returnInformation?.returnableLineItems?.nodes ?? [];

  const requestedLineItems = returnableItems
    .filter((item) => item.quantity > 0 && item.lineItem?.id)
    .map((item) => {
      const reasonId = item.lineItem.suggestedReturnReasonDefinitions?.nodes?.[0]?.id;
      /** @type {{lineItemId: string, quantity: number, customerNote: string, returnReasonDefinitionId?: string}} */
      const input = {
        lineItemId: item.lineItem.id,
        quantity: item.quantity,
        customerNote: 'Customer requested a return from the order details page.',
      };

      if (reasonId) {
        input.returnReasonDefinitionId = reasonId;
      }

      return input;
    });

  if (requestedLineItems.length === 0) {
    throw new Error('No returnable items are available for this order.');
  }

  const mutation = `
    mutation RequestOrderReturn($orderId: ID!, $requestedLineItems: [RequestedLineItemInput!]!) {
      orderRequestReturn(orderId: $orderId, requestedLineItems: $requestedLineItems) {
        return {
          id
          status
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `;

  const data = await customerAccountGraphQL(mutation, {
    orderId: details.id,
    requestedLineItems,
  });

  const payload = data.orderRequestReturn;
  const userError = payload?.userErrors?.[0];

  if (userError?.message) {
    throw new Error(userError.message);
  }

  if (!payload?.return?.id) {
    throw new Error('Shopify did not accept the return request.');
  }

  return payload.return;
}
