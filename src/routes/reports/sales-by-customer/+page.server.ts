import { getSalesByCustomer } from "#lib/server/db/queries/reports/sales-by-customer.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url }) => {
  const from = url.searchParams.get('from') || undefined;
  const to = url.searchParams.get('to') || undefined;

  const sales = await getSalesByCustomer(from, to)

  return {
    sales,
    filters: {
      from, to
    }
  }
}
