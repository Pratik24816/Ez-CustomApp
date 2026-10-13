import {customerAccountGraphQL} from './customer-account-api';

export interface Money {
  amount: string;
  currencyCode: string;
}

export interface OrderReturn {
  id: string;
  status: string;
}

export interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

export interface ProductImage {
  url: string;
  altText: string | null;
}

export interface OrderLineItem {
  id: string;
  name: string;
  quantity: number;
  image: ProductImage | null;
}

export interface CustomerOrder {
  id: string;
  name: string;
  createdAt: string;
  statusPageUrl: string;
  processedAt: string | null;
  cancelledAt: string | null;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: Money;
  lineItems: {
    nodes: OrderLineItem[];
  };
  returns: {
    nodes: OrderReturn[];
  };
}

interface CustomerOrdersQueryData {
  customer: {
    orders: {
      nodes: CustomerOrder[];
      pageInfo: PageInfo;
    };
  } | null;
}

export async function fetchCustomerOrders(after: string | null = null) {
  const query = `
    query CustomerOrders($after: String) {
      customer {
        orders(
          first: 20
          after: $after
          reverse: true
        ) {
          nodes {
            id
            name
            createdAt
            statusPageUrl
            processedAt
            cancelledAt
            financialStatus
            fulfillmentStatus

            totalPrice {
              amount
              currencyCode
            }

            lineItems(first: 10) {
              nodes {
                id
                name
                quantity
                image {
                  url
                  altText
                }
              }
            }

            returns(first: 10) {
              nodes {
                id
                status
              }
            }
          }

          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    }
  `;

  const data = await customerAccountGraphQL<CustomerOrdersQueryData>(
    query,
    {after},
  );

  return data.customer?.orders ?? {
    nodes: [],
    pageInfo: {
      hasNextPage: false,
      endCursor: null,
    },
  };
}