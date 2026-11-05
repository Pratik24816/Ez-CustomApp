const CUSTOMER_API_URL =
  'shopify://customer-account/api/2026-10/graphql.json';

interface GraphQLResponse<TData> {
  data?: TData;
  errors?: Array<{message: string}>;
}

export async function customerAccountGraphQL<TData>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<TData> {
  const response = await fetch(CUSTOMER_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query,
      variables,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Customer Account API request failed: ${response.status}`,
    );
  }

  const result = (await response.json()) as GraphQLResponse<TData>;

  if (result.errors?.length) {
    throw new Error(result.errors[0].message);
  }

  if (!result.data) {
    throw new Error('Customer Account API returned no data');
  }

  return result.data;
}
