<script lang="ts">
	import DatePicker from '#lib/components/common/DatePicker.svelte';
	import PageTitle from '#lib/components/layout/PageTitle.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card/index.ts';
	import { ArrowLeft, Printer } from '@lucide/svelte';
	import type { PageProps } from './$types';
	import { SvelteURL } from 'svelte/reactivity';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import {
		Table,
		TableBody,
		TableCell,
		TableHead,
		TableHeader,
		TableRow
	} from '#lib/components/ui/table/index.ts';
	import { formatCurrency, updateSearchParams } from '#lib/utils/common.ts';
	import {
		Tooltip,
		TooltipContent,
		TooltipProvider,
		TooltipTrigger
	} from '#lib/components/ui/tooltip/index.ts';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectTrigger
	} from '#lib/components/ui/select/index.ts';
	import { buildPdf } from './pdf';

	let { data }: PageProps = $props();
	const sales = $derived(data?.sales || []);
	const grandTotal = $derived(
		sales.map((s) => Number(s.item_total)).reduce((acc, sum) => acc + sum, 0)
	);
	let fromDate = $derived<Date | undefined>(
		data.filters.from ? new Date(data.filters.from) : undefined
	);
	let customers = $derived(data.customers);
	let selectedCustomer = $derived(data.filters.customer_id);
	let selectedCustomerName = $derived(
		data.customers.find((c) => c.id.toString() == selectedCustomer)?.name
	);

	let toDate = $derived<Date | undefined>(data.filters.to ? new Date(data.filters.to) : undefined);

	function applyFilter() {
		let search = page.url.searchParams.toString();

		if (fromDate) {
			search = updateSearchParams(search, { from: fromDate });
		}

		if (toDate) {
			search = updateSearchParams(search, { to: toDate });
		}

		if (selectedCustomer) {
			search = updateSearchParams(search, { customer_id: selectedCustomer });
		}

		const path = page.url;
		const url = new SvelteURL(path.toString());
		url.search = search;

		goto(url);
	}

	function clearFilter() {
		fromDate = undefined;
		toDate = undefined;
		selectedCustomer = undefined;
		goto('?', { replaceState: true });
	}

	async function onPrint() {
		await buildPdf({
			rows: sales,
			dateFrom: fromDate ?? new Date(),
			dateTo: toDate ?? new Date()
		});
	}
</script>

<svelte:head>
	<title>RamTech | Sales by Customer</title>
	<meta name="description" content="Sales by Customer Report" />
</svelte:head>

<section class="flex flex-col gap-6">
	<div class="flex flex-col gap-1">
		<Button
			href="/reports"
			variant="ghost"
			class="w-fit cursor-pointer !pl-0 text-muted-foreground hover:bg-slate-50 hover:text-black "
		>
			<ArrowLeft />
			<span class="text-sm">Back to Reports</span>
		</Button>
		<div class="flex items-center justify-between">
			<PageTitle
				title="Sales by Customer"
				subTitle="View sales order totals and details grouped by customer."
			/>
			<Button variant="outline" onclick={onPrint}>
				<Printer />
				Print
			</Button>
		</div>
	</div>

	<Card>
		<CardContent class="flex items-center justify-between">
			<div class="flex items-end gap-4">
				<div class="flex flex-col gap-1">
					<span class="text-sm font-medium text-muted-foreground">From</span>
					<DatePicker bind:value={fromDate} />
				</div>
				<div class="flex flex-col gap-1">
					<span class="text-sm font-medium text-muted-foreground">To</span>
					<DatePicker bind:value={toDate} />
				</div>
				<div class="flex flex-col gap-1">
					<span class="text-sm font-medium text-muted-foreground">To</span>
					<Select type="single" bind:value={selectedCustomer}>
						<SelectTrigger>
							{selectedCustomerName || 'Select Customer'}
						</SelectTrigger>
						<SelectContent>
							{#each customers as customer (customer.id)}
								<SelectItem value={customer.id.toString()}>{customer.name}</SelectItem>
							{/each}
						</SelectContent>
					</Select>
				</div>
				<Button onclick={applyFilter}>Apply Filter</Button>
				<Button variant="outline" onclick={clearFilter}>Clear</Button>
			</div>
		</CardContent>
	</Card>

	<Card>
		<CardHeader>
			<div class="flex items-center justify-between">
				<CardTitle>Sales Summary by Customer</CardTitle>
			</div>
		</CardHeader>
		<CardContent>
			<TooltipProvider>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>NAME</TableHead>
							<TableHead>ITEM DESCRIPTION</TableHead>
							<TableHead>SERIAL NO.</TableHead>
							<TableHead class="text-right">QTY</TableHead>
							<TableHead class="text-right">UP</TableHead>
							<TableHead class="text-right">TOTAL</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{#if sales.length === 0}
							<TableRow>
								<TableCell colspan={6} class="text-center text-muted-foreground">
									No sales orders found for the selected date range.
								</TableCell>
							</TableRow>
						{:else}
							{#each sales as row (row)}
								<TableRow>
									<TableCell>
										{row.customer_name}
									</TableCell>
									<TableCell>
										<Tooltip>
											<TooltipTrigger>
												<p class="max-w-72 truncate">{row.item_name}</p>
											</TooltipTrigger>
											<TooltipContent>
												<p class="max-w-52 text-wrap">
													{row.item_name}
												</p>
											</TooltipContent>
										</Tooltip>
									</TableCell>
									<TableCell>{row.item_serial_number || '--'}</TableCell>
									<TableCell class="text-right">{row.item_quantity}</TableCell>
									<TableCell class="text-right">{formatCurrency(row.item_price || '0')}</TableCell>
									<TableCell class="text-right">{formatCurrency(row.item_total || '0')}</TableCell>
								</TableRow>
							{/each}
						{/if}
					</TableBody>
				</Table>
				<hr class="mt-5" />
				<div class="flex items-center justify-between px-2">
					<p class="font-medium">Grand total:</p>
					<p class="font-medium">{formatCurrency(grandTotal)}</p>
				</div>
			</TooltipProvider>
		</CardContent>
	</Card>
</section>
