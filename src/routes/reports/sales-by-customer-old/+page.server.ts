import type { PageServerLoad } from './$types';
import { getSalesByCustomerOld } from '#lib/server/db/queries/reports/sales-by-customer.ts';

export const load: PageServerLoad = async ({ url }) => {
	const from = url.searchParams.get('from') || undefined;
	const to = url.searchParams.get('to') || undefined;

	const { summary, detailed } = await getSalesByCustomerOld(from, to);

	return {
		summary,
		detailed,
		filters: { from, to }
	};
};
