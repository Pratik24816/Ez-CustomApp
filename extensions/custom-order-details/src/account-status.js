import {formatDate} from './format';

/** @typedef {import('./order-summary').OrderDetails} OrderDetails */
/** @typedef {import('./order-summary').OrderReturn} OrderReturn */
/** @typedef {import('./order-summary').RequestedOrderEdit} RequestedOrderEdit */
/** @typedef {import('./order-summary').OrderImage} OrderImage */
/** @typedef {import('./order-summary').StatusLineItemRef} StatusLineItemRef */

/**
 * @typedef {{
 *   label: string,
 *   date: string | null,
 *   current: boolean,
 * }} AccountStatusStep
 */

/**
 * @typedef {'return' | 'x-circle' | 'check-circle' | 'order'} AccountStatusIcon
 */

/**
 * @typedef {{
 *   id: string,
 *   kind: 'return' | 'cancel',
 *   title: string,
 *   body: string,
 *   date: string | null,
 *   icon: AccountStatusIcon,
 *   thumbnail: {src: string | null, alt: string, totalItems: number},
 *   steps: AccountStatusStep[],
 * }} AccountStatusCard
 */

/**
 * @param {Array<{quantity?: number, lineItem?: StatusLineItemRef | null} | null | undefined>} lines
 * @returns {{src: string | null, alt: string, totalItems: number}}
 */
function thumbnailFromLines(lines) {
  let totalItems = 0;
  /** @type {StatusLineItemRef | null} */
  let first = null;

  for (const line of lines) {
    if (!line) {
      continue;
    }

    totalItems += Number(line.quantity) || 0;

    if (!first && line.lineItem) {
      first = line.lineItem;
    }
  }

  return {
    src: first?.image?.url ?? null,
    alt: first?.name || 'Order item',
    totalItems: totalItems || 1,
  };
}

/**
 * Prefer the most meaningful date for a return card heading.
 * @param {OrderReturn} item
 * @returns {string | null}
 */
function returnCardDate(item) {
  const status = (item.status || '').toUpperCase();

  if (status === 'CLOSED' || status === 'DECLINED' || status === 'CANCELED') {
    return item.closedAt || item.updatedAt || item.createdAt;
  }

  return item.updatedAt || item.createdAt;
}

/**
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
function displayDate(value) {
  if (!value) {
    return null;
  }

  return formatDate(value);
}

/**
 * @param {OrderReturn} item
 * @returns {AccountStatusCard | null}
 */
function cardFromReturn(item) {
  const status = (item.status || '').toUpperCase();
  const lines = item.returnLineItems?.nodes ?? [];
  const thumbnail = thumbnailFromLines(lines);
  const created = displayDate(item.createdAt);
  const latest = displayDate(returnCardDate(item));

  /** @type {AccountStatusCard} */
  const base = {
    id: `return-${item.id}`,
    kind: 'return',
    title: '',
    body: '',
    date: latest,
    icon: 'return',
    thumbnail,
    steps: [],
  };

  switch (status) {
    case 'REQUESTED':
      return {
        ...base,
        title: 'Return requested',
        body: 'Your return request was sent and is being reviewed. We’ll email you once it’s been completed.',
        icon: 'return',
        steps: [
          {label: 'Return requested', date: created || latest, current: true},
        ],
      };

    case 'OPEN':
      return {
        ...base,
        title: 'Return in progress',
        body: 'Your return is being processed. We’ll email you when it’s complete.',
        icon: 'return',
        steps: [
          {label: 'Return in progress', date: latest, current: true},
          {label: 'Return requested', date: created, current: false},
        ],
      };

    case 'DECLINED':
      return {
        ...base,
        title: 'Return request declined',
        body: 'Your return request was declined. Contact the store if you have questions.',
        icon: 'x-circle',
        steps: [
          {label: 'Return request declined', date: latest, current: true},
          {label: 'Return requested', date: created, current: false},
        ],
      };

    case 'CANCELED':
      return {
        ...base,
        title: 'Return canceled',
        body: 'This return was canceled. Contact the store if you still need help.',
        icon: 'x-circle',
        steps: [
          {label: 'Return canceled', date: latest, current: true},
          {label: 'Return requested', date: created, current: false},
        ],
      };

    case 'CLOSED':
      return {
        ...base,
        title: 'Returned',
        body: 'Your return has been completed.',
        icon: 'check-circle',
        steps: [
          {label: 'Returned', date: latest, current: true},
          {label: 'Return requested', date: created, current: false},
        ],
      };

    default:
      return null;
  }
}

/**
 * @param {RequestedOrderEdit} item
 * @returns {AccountStatusCard | null}
 */
function cardFromOrderEdit(item) {
  const status = (item.status || '').toUpperCase();
  const lines = item.lineItems?.removals?.nodes ?? [];
  const thumbnail = thumbnailFromLines(lines);

  /** @type {AccountStatusCard} */
  const base = {
    id: `cancel-${item.id}`,
    kind: 'cancel',
    title: '',
    body: '',
    date: null,
    icon: 'order',
    thumbnail,
    steps: [],
  };

  switch (status) {
    case 'REQUESTED':
      return {
        ...base,
        title: 'Cancellation requested',
        body: 'Your cancellation request was sent and is being reviewed by the store.',
        icon: 'order',
        steps: [
          {label: 'Cancellation requested', date: null, current: true},
        ],
      };

    case 'DECLINED':
      return {
        ...base,
        title: 'Cancellation declined',
        body: 'Your item is already being processed and can no longer be canceled.',
        icon: 'x-circle',
        steps: [
          {label: 'Cancellation declined', date: null, current: true},
          {label: 'Cancellation requested', date: null, current: false},
        ],
      };

    case 'RESOLVED':
      return {
        ...base,
        title: 'Cancellation completed',
        body: 'Your cancellation request was completed by the store.',
        icon: 'check-circle',
        steps: [
          {label: 'Cancellation completed', date: null, current: true},
          {label: 'Cancellation requested', date: null, current: false},
        ],
      };

    default:
      return null;
  }
}

/**
 * Builds Shopify-native style account status walkthrough cards for this order.
 * Newest activity first (returns by updated/created, then cancel edits).
 * @param {OrderDetails} details
 * @returns {AccountStatusCard[]}
 */
export function buildAccountStatusCards(details) {
  /** @type {Array<{sortAt: number, card: AccountStatusCard}>} */
  const ranked = [];

  for (const item of details.returns?.nodes ?? []) {
    const card = cardFromReturn(item);
    if (!card) {
      continue;
    }

    const sortSource = returnCardDate(item) || item.createdAt || '';
    ranked.push({
      sortAt: sortSource ? new Date(sortSource).getTime() : 0,
      card,
    });
  }

  for (const item of details.requestedOrderEdits?.nodes ?? []) {
    const card = cardFromOrderEdit(item);
    if (!card) {
      continue;
    }

    // Customer Account API has no edit timestamps — keep after dated returns.
    ranked.push({sortAt: 0, card});
  }

  ranked.sort((left, right) => right.sortAt - left.sortAt);

  return ranked.map((entry) => entry.card);
}
