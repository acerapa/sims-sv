import { getCustomersIdAndName } from '#lib/server/db/queries/customers.ts';
import { getSalesByCustomer } from '#lib/server/db/queries/reports/sales-by-customer.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const from = url.searchParams.get('from') || undefined;
	const to = url.searchParams.get('to') || undefined;
	const customerId = url.searchParams.get('customer_id') || undefined;

	const sales = await getSalesByCustomer(from, to, Number(customerId));
	const customers = await getCustomersIdAndName();

	return {
		sales,
		customers,
		filters: {
			from,
			to,
			customer_id: customerId
		}
	};
};
