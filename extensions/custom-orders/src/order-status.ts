import type {CustomerOrder} from './orders';

const ACTIVE_RETURN_STATUSES = new Set(['OPEN', 'REQUESTED']);

export function getOrderStatus(order: CustomerOrder): string {
  if (order.cancelledAt) {
    return 'Cancelled';
  }

  const returns = order.returns?.nodes ?? [];
  const returnStatuses = returns.map((item) => item.status.toUpperCase());

  if (returnStatuses.includes('CLOSED')) {
    return 'Returned';
  }

  if (returnStatuses.some((status) => ACTIVE_RETURN_STATUSES.has(status))) {
    return 'Return in progress';
  }

  const financialStatus = order.financialStatus?.toUpperCase() ?? '';

  if (financialStatus === 'REFUNDED') {
    return 'Refunded';
  }

  if (financialStatus === 'PARTIALLY_REFUNDED') {
    return 'Partially refunded';
  }

  switch (order.fulfillmentStatus?.toUpperCase()) {
    case 'FULFILLED':
      return 'Delivered';

    case 'PARTIALLY_FULFILLED':
      return 'Partially fulfilled';

    case 'IN_PROGRESS':
      return 'Processing';

    case 'ON_HOLD':
      return 'On hold';

    case 'SCHEDULED':
      return 'Scheduled';

    default:
      return 'Confirmed';
  }
}