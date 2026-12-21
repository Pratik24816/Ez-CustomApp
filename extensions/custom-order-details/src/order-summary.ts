import {customerAccountGraphQL} from './customer-account-api';

export interface Money {
  amount: string;
  currencyCode: string;
}

export interface OrderImage {
  url: string;
  altText: string | null;
}

export interface OrderLine {
  id: string;
  name: string;
  variantTitle: string | null;
  presentmentTitle: string | null;
  sku: string | null;
  quantity: number;
  variantId: string | null;
  image: OrderImage | null;
  currentTotalPrice: Money | null;
  totalDiscount: Money | null;
}

export interface TrackingInfo {
  company: string | null;
  number: string | null;
  url: string | null;
}

export interface FulfillmentEvent {
  id: string;
  status: string;
  happenedAt: string;
}

export interface FulfillmentLineItemNode {
  id: string;
  quantity: number | null;
  lineItem: {
    id: string;
    name: string;
    image: OrderImage | null;
  };
}

export interface OrderFulfillment {
  id: string;
  status: string | null;
  createdAt: string;
  estimatedDeliveryAt: string | null;
  latestShipmentStatus: string | null;
  trackingInformation: TrackingInfo[];
  fulfillmentLineItems: {
    nodes: FulfillmentLineItemNode[];
  };
  events: {
    nodes: FulfillmentEvent[];
  };
}

export interface OrderAddress {
  name: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  zip: string | null;
  country: string | null;
  phoneNumber: string | null;
}

export interface OrderTransaction {
  id: string;
  kind: string | null;
  status: string | null;
  processedAt: string | null;
  typeDetails: {
    name: string | null;
  } | null;
  transactionAmount: {
    presentmentMoney: Money;
  };
  paymentDetails: {
    cardBrand: string | null;
  } | null;
}

export interface ReturnReasonDefinition {
  id: string;
  name: string;
  handle: string;
}

export interface ReturnableLineItem {
  quantity: number;
  lineItem: {
    id: string;
    name: string;
    suggestedReturnReasonDefinitions: {
      nodes: ReturnReasonDefinition[];
    };
  };
}

/** Line item snapshot used by return / cancel walkthrough cards. */
export interface StatusLineItemRef {
  id: string;
  name: string;
  image: OrderImage | null;
}

export interface ReturnLineItemNode {
  quantity: number;
  lineItem?: StatusLineItemRef | null;
}

export interface OrderReturn {
  id: string;
  status: string;
  name: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  closedAt: string | null;
  returnLineItems: {
    nodes: ReturnLineItemNode[];
  };
}

export interface RequestedOrderEditRemoval {
  id: string;
  quantity: number;
  lineItem: StatusLineItemRef;
}

export interface RequestedOrderEdit {
  id: string;
  status: string;
  lineItems: {
    removals: {
      nodes: RequestedOrderEditRemoval[];
    } | null;
  };
}

/** Unfulfilled line units eligible for a cancel-items request. */
export interface EditableLineItem {
  quantity: number;
  lineItem: {
    id: string;
    name: string;
    image: OrderImage | null;
    currentTotalPrice: Money | null;
  };
}

export interface IneligibleEditLineItem {
  quantity: number;
  lineItem: {
    id: string;
    name: string;
  };
}

export interface OrderRequestedEditInformation {
  hasEditableLineItems: boolean;
  editableLineItems: {
    nodes: EditableLineItem[];
  };
  ineligibleLineItems: {
    nodes: IneligibleEditLineItem[];
  };
}

export interface OrderDetails {
  id: string;
  name: string;
  confirmationNumber: string | null;
  processedAt: string;
  cancelledAt: string | null;
  email: string | null;
  phone: string | null;
  financialStatus: string | null;
  fulfillmentStatus: string;
  subtotal: Money | null;
  totalShipping: Money;
  totalTax: Money | null;
  totalDuties: Money | null;
  totalTip: Money | null;
  totalPrice: Money;
  totalRefunded: Money;
  shippingLine: {
    title: string;
  } | null;
  shippingAddress: OrderAddress | null;
  paymentInformation: {
    paymentStatus: string | null;
    totalPaidAmount: Money;
  } | null;
  transactions: OrderTransaction[];
  returns: {
    nodes: OrderReturn[];
  };
  requestedOrderEdits: {
    nodes: RequestedOrderEdit[];
  };
  requestedEditInformation: OrderRequestedEditInformation | null;
  fulfillments: {
    nodes: OrderFulfillment[];
  };
  lineItems: {
    nodes: OrderLine[];
  };
  returnInformation: {
    nonReturnableSummary: {
      nonReturnableReasons: string[];
    } | null;
    returnableLineItems: {
      nodes: ReturnableLineItem[];
    };
  } | null;
}

interface OrderDetailsQueryData {
  order: OrderDetails | null;
}

export async function fetchOrderDetails(id: string): Promise<OrderDetails | null> {
  const query = `
    query OrderDetails($id: ID!) {
      order(id: $id) {
        id
        name
        confirmationNumber
        processedAt
        cancelledAt
        email
        phone
        financialStatus
        fulfillmentStatus
        subtotal { amount currencyCode }
        totalShipping { amount currencyCode }
        totalTax { amount currencyCode }
        totalDuties { amount currencyCode }
        totalTip { amount currencyCode }
        totalPrice { amount currencyCode }
        totalRefunded { amount currencyCode }
        shippingLine { title }
        shippingAddress {
          name
          company
          address1
          address2
          city
          province
          zip
          country
          phoneNumber
        }
        paymentInformation {
          paymentStatus
          totalPaidAmount { amount currencyCode }
        }
        transactions {
          id
          kind
          status
          processedAt
          typeDetails { name }
          transactionAmount {
            presentmentMoney { amount currencyCode }
          }
          paymentDetails {
            ... on CardPaymentDetails {
              cardBrand
            }
          }
        }
        returns(first: 10) {
          nodes {
            id
            status
            name
            createdAt
            updatedAt
            closedAt
            returnLineItems(first: 10) {
              nodes {
                quantity
                ... on ReturnLineItem {
                  lineItem {
                    id
                    name
                    image { url altText }
                  }
                }
              }
            }
          }
        }
        requestedOrderEdits(first: 10) {
          nodes {
            id
            status
            lineItems {
              removals(first: 10) {
                nodes {
                  id
                  quantity
                  lineItem {
                    id
                    name
                    image { url altText }
                  }
                }
              }
            }
          }
        }
        requestedEditInformation {
          hasEditableLineItems
          editableLineItems(first: 50) {
            nodes {
              quantity
              lineItem {
                id
                name
                image { url altText }
                currentTotalPrice { amount currencyCode }
              }
            }
          }
          ineligibleLineItems(first: 50) {
            nodes {
              quantity
              lineItem {
                id
                name
              }
            }
          }
        }
        returnInformation {
          nonReturnableSummary {
            nonReturnableReasons
          }
          returnableLineItems(first: 50) {
            nodes {
              quantity
              lineItem {
                id
                name
                suggestedReturnReasonDefinitions(first: 5) {
                  nodes {
                    id
                    name
                    handle
                  }
                }
              }
            }
          }
        }
        fulfillments(first: 10) {
          nodes {
            id
            status
            createdAt
            estimatedDeliveryAt
            latestShipmentStatus
            trackingInformation { company number url }
            fulfillmentLineItems(first: 50) {
              nodes {
                id
                quantity
                lineItem {
                  id
                  name
                  image { url altText }
                }
              }
            }
            events(first: 8) {
              nodes { id status happenedAt }
            }
          }
        }
        lineItems(first: 50) {
          nodes {
            id
            name
            variantTitle
            presentmentTitle
            sku
            quantity
            variantId
            image { url altText }
            currentTotalPrice { amount currencyCode }
            totalDiscount { amount currencyCode }
          }
        }
      }
    }
  `;

  const data = await customerAccountGraphQL<OrderDetailsQueryData>(query, {id});

  return data.order;
}
