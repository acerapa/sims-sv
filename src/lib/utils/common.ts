import { SvelteURLSearchParams } from 'svelte/reactivity';
import z from 'zod';

export function getRoleLabel(role: string) {
	return role.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function findErrorByKey(
	issues: z.core.$ZodIssue[] | undefined,
	key: string
): z.core.$ZodIssue[] | undefined {
	if (!issues) return undefined;
	return issues.filter((issue) => issue.path[0] === key);
}

export function formatCurrency(value: string | number) {
	const num = typeof value === 'string' ? parseFloat(value || '0') : value;
	return `₱${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Same as formatCurrency without the symbol — D.R. item rows print bare amounts; only the
// SUB-TOTAL/TOTAL rows carry the currency prefix (client, 2026-11)
export function formatPlainCurrency(value: string | number) {
	const num = typeof value === 'string' ? parseFloat(value || '0') : value;
	return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function debounce<T extends (...args: unknown[]) => void>(func: T, wait: number) {
	let timeout: ReturnType<typeof setTimeout> | undefined;
	return function (...args: Parameters<T>) {
		clearTimeout(timeout);
		timeout = setTimeout(() => func(...args), wait);
	};
}

export function capitalizeFirstLetter(word: string): string {
	if (!word) return word;
	return word.charAt(0).toUpperCase() + word.slice(1);
}

export function dayAfter(value: string) {
	const date = new Date(value);
	date.setDate(date.getDate() + 1);
	return date;
}

export function updateSearchParams(
	searchParams: string,
	updates: Record<string, string | number | Date | null | undefined>
): string {
	const params = new SvelteURLSearchParams(searchParams);

	for (const [key, value] of Object.entries(updates)) {
		if (value === null || value === '') {
			params.delete(key);
		} else {
			params.set(key, String(value));
		}
	}

	return params.toString();
}
