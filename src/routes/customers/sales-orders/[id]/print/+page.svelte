<script lang="ts">
	import { jsPDF } from 'jspdf';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { formatCurrency, formatPlainCurrency } from '#lib/utils/common.ts';
	import { PDF_FOOTER_BAND, formatCurrencyPdf, openPdfInNewTab, safeNum } from '#lib/utils/pdf.ts';
	import type { PageProps } from './$types';
	import { buildDrPdf, formatDateShort } from './pdf';
	import type { DeliveryReceiptItem, DrPaperFormat } from './pdf';

	import { WARRANTY_TEXT } from '#lib/const.ts'

	let { data }: PageProps = $props();
	let order = $derived(data.salesOrder);
	let paperFormat = $state<DrPaperFormat>('letter');
	// Serial No. column sizes to the receipt's longest value (same fit as the PDF); Item Description absorbs it
	let serialPct = $derived(
		serialWPercent(order.items.map((item) => String(item.serial_number ?? '')))
	);
	let subtotal = $derived(
		order.items.reduce((sum, item) => sum + Number(item.total_price || 0), 0)
	);
	// UP/Total size to the receipt's widest amount (same fit as the PDF); Item Description absorbs them
	let upPct = $derived(upWPercent(order.items));
	let amountPct = $derived(totalWPercent(order.items, subtotal, order.total_cost));
	// Mirror the PDF: blank rows stretch the items table so the warranty + signatures close the
	// page; drItemsTop follows the content-sized Name/Address box exactly like the PDF does
	let spacerRows = $derived(
		Array.from(
			{
				length: drSpacerRows(
					order.items,
					order.total_cost,
					drItemsTop(order.customer?.address),
					paperFormat
				)
			},
			(_, i) => i
		)
	);

	// Items-table preview fit, ported from pdf.ts (jsPDF era, commit 7b5ed49): the Serial
	// No./UP/Total columns size to this receipt's widest value, and blank spacer rows stretch
	// the table so the warranty + signatures close the page. pdf.ts now builds with pdfmake
	// and dropped these exports; the preview is their only remaining consumer, so they live
	// here. Keep in sync with the PDF's row/width math or the two drift apart.
	type Amount = number | string | null | undefined;

	const PAGE_HEIGHT_PT: Record<DrPaperFormat, number> = { letter: 792, legal: 1008 };
	const DATA_ROW_HEIGHT = 26; // 9mm — spacer + totals rows (the preview's 9mm rows)
	// Client 2026-11-09: compact item rows; 2026-11-16: 13pt (≈4.6mm) — one pt per item buys
	// the signature its bottom clearance on full tables, where no spacer row is left to shave
	const ITEM_ROW_HEIGHT = 13;
	// one wrapped 9pt line inside an item row (9 × jsPDF's 1.15 lineSpacingFactor) — rows are
	// content-sized, so the spacer math must account for wrapped lines
	const DR_ITEM_LINE_H = 10.35;
	// Column math (pt, on a 531.9pt table): Serial No., UP and Total size to this receipt's
	// widest value and Item Description absorbs the rest — client 2026-11: the fixed amount
	// widths left a blank gap before the right-aligned amounts
	const QTY_W = 37.2;
	const SERIAL_FALLBACK = 85.1;
	const AMOUNT_PAD = 10; // left+right 5pt cell padding on the amount cells
	const UP_FLOOR = 24; // "UP" header + AMOUNT_PAD
	const TOTAL_FLOOR = 42; // "Php 0.00" (the totals rows) + AMOUNT_PAD
	const UNIT_PRICE_MAX = 56; // worst case: bare "999,999.99" + AMOUNT_PAD
	const TOTAL_MAX = 82; // worst case: "Php 999,999.99" on the totals rows + AMOUNT_PAD
	// 271.6: description's share at the serial floor with worst-case amount columns — includes
	// the 7.8pt freed by dropping "Php" from the item rows
	const TABLE_WIDTH = 271.6 + SERIAL_FALLBACK + QTY_W + UNIT_PRICE_MAX + TOTAL_MAX; // 531.9pt, invariant
	// Page anatomy constants — the PDF's fixed header, Name/Address box, and the block below
	// the table (warranty + signatures + footer band) that the items table must not crowd
	const DR_HEADER_H = 132; // fixed header's last rule — the Name/Address box starts here
	const DR_NAME_BOX_W = 255; // 48% of the printable width
	const DR_NAME_BOX_GAP = 14; // gap from the box bottom to the items table
	const DR_ITEMS_TOP = 204; // DR_HEADER_H + one-line box (58) + gap
	const DR_TABLE_HEAD = 20; // table header row (9pt cell + padding)
	const DR_TOTAL_ROWS = 2; // SUB-TOTAL + TOTAL AMOUNT are the table's final rows (client, 2026-11)
	const DR_BELOW_TABLE = 124; // gap + warranty block height
	const DR_SIG_NEED = 77; // signature block height
	const DR_SIG_CLEARANCE = 20; // extra room below the signature block (client 2026-11-16)

	// +12pt of cell padding; capped at 150pt so a huge serial wraps inside its cell instead of
	// squashing the description column
	function serialColumnWidth(doc: jsPDF, serials: string[]): number {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(9);
		const longest = serials.reduce((max, value) => Math.max(max, doc.getTextWidth(value)), 0);
		return Math.min(150, Math.max(SERIAL_FALLBACK, Math.ceil(longest) + 12));
	}

	// the same fit as a share of the table width — the on-screen preview sizes its column with it
	function serialWPercent(serials: string[]): number {
		const doc = new jsPDF({ unit: 'pt' });
		return (serialColumnWidth(doc, serials) / TABLE_WIDTH) * 100;
	}

	// The UP/Total columns fit this receipt's widest value — headers and the "Php …" totals-row
	// amounts included. The SUB-TOTAL / TOTAL AMOUNT rows render bold and bold glyphs are
	// wider than the normal item-row digits — the column must fit both, or the bold amount
	// wraps to two lines and the row grows past DATA_ROW_HEIGHT (SO #71: the 30.7pt
	// grand-total row pushed the signatures to page 2)
	function fitAmountColumn(
		doc: jsPDF,
		values: string[],
		boldValues: string[],
		floor: number
	): number {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(9);
		let widest = values.reduce((max, value) => Math.max(max, doc.getTextWidth(value)), 0);
		if (boldValues.length) {
			doc.setFont('helvetica', 'bold');
			widest = Math.max(widest, ...boldValues.map((value) => doc.getTextWidth(value)));
		}
		return Math.max(floor, Math.ceil(widest) + AMOUNT_PAD);
	}

	function upColumnWidth(doc: jsPDF, items: DeliveryReceiptItem[]): number {
		return fitAmountColumn(
			doc,
			['UP', ...items.map((item) => plainAmount(item.unit_price))],
			[],
			UP_FLOOR
		);
	}

	function totalColumnWidth(
		doc: jsPDF,
		items: DeliveryReceiptItem[],
		subtotal: number,
		grandTotal: Amount
	): number {
		return fitAmountColumn(
			doc,
			['Total', ...items.map((item) => plainAmount(item.total_price))],
			[formatCurrencyPdf(subtotal), formatCurrencyPdf(grandTotal)],
			TOTAL_FLOOR
		);
	}

	function upWPercent(items: DeliveryReceiptItem[]): number {
		const doc = new jsPDF({ unit: 'pt' });
		return (upColumnWidth(doc, items) / TABLE_WIDTH) * 100;
	}

	function totalWPercent(
		items: DeliveryReceiptItem[],
		subtotal: number,
		grandTotal: Amount
	): number {
		const doc = new jsPDF({ unit: 'pt' });
		return (totalColumnWidth(doc, items, subtotal, grandTotal) / TABLE_WIDTH) * 100;
	}

	// Item rows print bare amounts — the "Php" prefix stays only on the SUB-TOTAL /
	// TOTAL AMOUNT rows (client, 2026-11)
	function plainAmount(value: Amount): string {
		const num = typeof value === 'string' ? parseFloat(value || '0') : (value ?? 0);
		return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	// Box height fits its content (client, 2026-11): name zone + one 12pt per wrapped address
	// line + padding; was a fixed 96pt with a clipped 5-line cap
	function nameBoxHeight(addressLineCount: number): number {
		return Math.max(50, 36 + addressLineCount * 12 + 10);
	}

	// Address lines at render size (9pt) — the wrap rule shared by the PDF's Name/Address
	// box and the preview's spacer math, so the two can't drift apart
	function measureAddressLines(doc: jsPDF, address: string | null | undefined): string[] {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(9);
		return address ? doc.splitTextToSize(address, DR_NAME_BOX_W - 12) : [];
	}

	// Items-table top for a customer address: the same math the PDF's Name/Address box draws,
	// so the preview computes its spacer rows from the real table top (a multi-line address
	// used to desync the two — the preview assumed DR_ITEMS_TOP and over-stretched)
	function drItemsTop(address: string | null | undefined): number {
		const doc = new jsPDF({ unit: 'pt' });
		const lines = measureAddressLines(doc, address).length;
		return DR_HEADER_H + nameBoxHeight(lines) + DR_NAME_BOX_GAP;
	}

	// The item rows' real height: each row is the compact ITEM_ROW_HEIGHT unless its name or
	// serial wraps in its column, where every extra wrapped line adds a full line of height
	// (rows are content-sized — a fixed 13pt-per-row count made long-named receipts overshoot
	// the page and pushed the signatures to page 2, SO #71)
	function drItemRowsHeight(doc: jsPDF, items: DeliveryReceiptItem[], totalCost: Amount): number {
		const serials = items.map((item) => String(item.serial_number ?? ''));
		const subtotal = items.reduce((sum, item) => sum + safeNum(item.total_price), 0);
		const serialW = serialColumnWidth(doc, serials);
		const upW = upColumnWidth(doc, items);
		const totalW = totalColumnWidth(doc, items, subtotal, totalCost);
		const descW = TABLE_WIDTH - serialW - QTY_W - upW - totalW;
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(9);
		const wrapLines = (text: string, width: number): number =>
			text ? doc.splitTextToSize(text, width).length : 1;
		return items.reduce((height, item) => {
			const name = item.package?.name || item.product?.sales_description || '—';
			const lines = Math.max(
				wrapLines(name, descW - 10),
				wrapLines(String(item.serial_number ?? ''), serialW - 10)
			);
			return height + Math.max(ITEM_ROW_HEIGHT, lines * DR_ITEM_LINE_H);
		}, 0);
	}

	// Client 2026-10-30: "extend the table and push the warranty text and the signatures to
	// the bottom" — the blank table rows that absorb the free space for this item list so the
	// warranty paragraph opens right below the table and the signatures close the page
	// (single-page orders). Long orders return 0 and keep their natural flow.
	function drSpacerRows(
		items: DeliveryReceiptItem[],
		totalCost: Amount,
		itemsTop: number = DR_ITEMS_TOP,
		format: DrPaperFormat = 'letter'
	): number {
		const pageHeight = PAGE_HEIGHT_PT[format];
		const maxTableBottom =
			pageHeight - PDF_FOOTER_BAND - DR_SIG_NEED - DR_SIG_CLEARANCE - DR_BELOW_TABLE;
		const doc = new jsPDF({ unit: 'pt' });
		const naturalBottom =
			itemsTop +
			DR_TABLE_HEAD +
			drItemRowsHeight(doc, items, totalCost) +
			DR_TOTAL_ROWS * DATA_ROW_HEIGHT;
		const gap = maxTableBottom - naturalBottom;
		return gap > 0 ? Math.floor(gap / DATA_ROW_HEIGHT) : 0;
	}

	async function handlePrint() {
		// Print the generated PDF: the new tab prints itself once the PDF has loaded
		openPdfInNewTab(await buildDrPdf(order, paperFormat), true);
	}

	// <style> content is never parsed as a Svelte template, so the @page size can't be
	// dynamic in the scoped style — keep that one rule in a head <style> that follows the toggle
	function pageStyle(_el: HTMLElement, format: DrPaperFormat) {
		const rule = (f: DrPaperFormat) => `@page { size: ${f} portrait; margin: 8mm; }`;
		const style = document.createElement('style');
		style.textContent = rule(format);
		document.head.appendChild(style);
		return {
			update(next: DrPaperFormat) {
				style.textContent = rule(next);
			},
			destroy() {
				style.remove();
			}
		};
	}
</script>

<svelte:head>
	<title>Print D.R. SO-{order.id}</title>
</svelte:head>

<div class="receipt-page" class:legal={paperFormat === 'legal'} use:pageStyle={paperFormat}>
	<div class="no-print mb-4 flex items-center justify-between">
		<Button variant="outline" onclick={() => goto(resolve('customers/sales-orders'))}
			>Back to Sales Orders</Button
		>

		<div class="flex items-center gap-2">
			<label for="dr-paper-size" class="text-sm text-muted-foreground">Paper size</label>
			<select
				id="dr-paper-size"
				class="h-9 rounded-md border border-input bg-background px-3 text-sm"
				bind:value={paperFormat}
			>
				<option value="letter">Letter</option>
				<option value="legal">Legal</option>
			</select>
			<Button onclick={handlePrint}>Print</Button>
		</div>
	</div>

	<header class="dr-header">
		<div class="company">
			<div class="brand-row">
				<img src="/ramtech-logo.jpg" alt="RAM Tech Ventures logo" class="brand-logo" />
				<h1>RAM TECH VENTURES INC.</h1>
			</div>
			<p>BARTOLOME BLDG., MAGSAYSAY ST. BLVD.</p>
			<p>BRGY. EAST AWANG POB.,</p>
			<p>CALBAYOG CITY, SAMAR</p>
		</div>
		<div class="title-area">
			<h2 class="dr-title">D.R</h2>
			<table class="reference-table">
				<tbody>
					<tr>
						<td>
							<span class="cell-label">DATE</span>
							{formatDateShort(order.date_ordered)}
						</td>
						<td>
							<span class="cell-label">S.O. NO.</span>
							{order.id}
						</td>
					</tr>
					<tr>
						<td><span class="cell-label">P.O. NO.</span></td>

						<td>
							<span class="cell-label">REP</span>
							{order.staff?.name || ''}
						</td>
					</tr>
				</tbody>
			</table>
		</div>
	</header>

	<section class="name-address">
		<div class="box-title">Name/Address</div>
		<div class="customer-details">
			<strong>{order.customer?.name || '—'}</strong>
			{#if order.customer?.address}<span>{order.customer.address}</span>{/if}
		</div>
	</section>

	<table class="items-table">
		<thead>
			<tr>
				<th class="item-column">Item Description</th>
				<th class="serial-column" style="width: {serialPct}%">Serial No.</th>
				<th class="quantity-column">Qty</th>
				<th class="rate-column" style="width: {upPct}%">UP</th>
				<th class="amount-column" style="width: {amountPct}%">Total</th>
			</tr>
		</thead>
		<tbody>
			{#each order.items as item (item.id)}
				<tr>
					<td class="!border-t-transparent !border-b-transparent"
						>{item.package?.name || item.product?.sales_description || '—'}</td
					>
					<td class="!border-t-transparent !border-b-transparent">{item.serial_number || ''}</td>
					<td class="number !border-t-transparent !border-b-transparent">{item.quantity}</td>
					<td class="number !border-t-transparent !border-b-transparent"
						>{formatPlainCurrency(item.unit_price)}</td
					>
					<td class="number !border-t-transparent !border-b-transparent"
						>{formatPlainCurrency(item.total_price)}</td
					>
				</tr>
			{/each}
			{#each spacerRows as spacerIndex (spacerIndex)}
				<tr class="spacer-row">
					<td class="!border-t-transparent !border-b-transparent"></td>
					<td class="!border-t-transparent !border-b-transparent"></td>
					<td class="number !border-t-transparent !border-b-transparent"></td>
					<td class="number !border-t-transparent !border-b-transparent"></td>
					<td class="number !border-t-transparent !border-b-transparent"></td>
				</tr>
			{/each}
			<!-- Total rows are ruled (client, 2026-11): top, between, and bottom borders close the table above the warranty -->
			<tr class="subtotal-row">
				<td colspan="4"><strong>SUB-TOTAL</strong></td>
				<td class="number">{formatCurrency(subtotal)}</td>
			</tr>
			<tr class="grand-row">
				<td colspan="4"><strong>TOTAL AMOUNT</strong></td>
				<td class="number"><strong>{formatCurrency(order.total_cost)}</strong></td>
			</tr>
		</tbody>
	</table>

	<section class="warranty">
		<h3>FOR WARRANTY SERVICE:</h3>
		<p>{WARRANTY_TEXT}</p>
	</section>

	<div class="signatures">
		<div class="sig sig-left">
			<div class="sig-line"></div>
			<p>Signature over Printed Name</p>
			<strong>Inventory</strong>
		</div>
		<div class="sig sig-right">
			<div class="sig-line"></div>
			<p>Signature over Printed Name</p>
			<strong>Received By</strong>
		</div>
		<div class="sig sig-center">
			<div class="sig-line"></div>
			<p>Signature over Printed Name</p>
			<strong>Branch Manager</strong>
		</div>
	</div>
</div>

<style>
	.receipt-page {
		box-sizing: border-box;
		width: 100%;
		max-width: 210mm;
		min-height: 250mm;
		margin: 0 auto;
		padding: 8mm;
		background: #fff;
		color: #000;
		font-family: Arial, Helvetica, sans-serif;
		/* client 2026-10-30: larger text across the document */
		font-size: 12px;
	}

	/* Legal paper is 14in tall vs letter's 11in — keep the preview page as tall as the PDF */
	.receipt-page.legal {
		min-height: 356mm;
	}

	.dr-header {
		display: grid;
		grid-template-columns: 1fr 1fr;
		align-items: start;
		gap: 8mm;
		margin-bottom: 5mm;
	}

	.brand-row {
		display: flex;
		align-items: center;
		gap: 3mm;
		margin-bottom: 2mm;
	}

	.brand-logo {
		width: 16mm;
		height: 16mm;
		object-fit: contain;
	}

	.company h1 {
		/* client 2026-10-30: bold, no border box */
		margin: 0;
		font-size: 18px;
		font-weight: 700;
	}

	.company p {
		margin: 0;
		font-size: 11px;
		line-height: 1.3;
	}

	.title-area {
		text-align: center;
	}

	.dr-title {
		margin: 0 0 3mm;
		font-size: 26px;
		font-weight: 700;
	}

	table {
		border-collapse: collapse;
	}

	th,
	td {
		border: 1px solid #000;
		padding: 2mm;
	}

	.reference-table {
		width: 38%;
		margin-left: auto;
		font-size: 9px;
	}

	.reference-table td {
		text-align: left;
		padding: 1.2mm 1.5mm;
	}

	.cell-label {
		display: block;
		font-size: 8px;
		font-weight: 700;
	}

	.name-address {
		width: 48%;
		min-height: 18mm; /* content-sized — grows with the address, like the PDF box */
		height: auto;
		border: 1px solid #000;
		margin-bottom: 6mm;
	}

	.box-title {
		height: 8mm;
		padding: 1.5mm;
		border-bottom: 1px solid #000;
		font-weight: bold;
	}

	.customer-details {
		display: flex;
		flex-direction: column;
		gap: 1mm;
		padding: 2mm;
	}

	.items-table {
		width: 100%;
		table-layout: fixed;
	}

	.items-table th {
		text-align: center;
		font-weight: 400;
	}

	.item-column {
		/* flex column: absorbs whatever the Serial No. column takes (mirrors the PDF) */
	}
	.serial-column {
		width: 16%; /* inline style overrides with the fit from serialWPercent() */
	}
	.quantity-column {
		width: 7%;
	}
	.rate-column {
		width: 10.5%; /* fallback — inline style overrides with the fit from upWPercent() */
	}
	.amount-column {
		width: 15.4%; /* fallback — inline style overrides with the fit from totalWPercent() */
	}

	.items-table tbody td {
		height: 9mm;
		vertical-align: top;
	}

	/* Client 2026-11-09: items sit flush vertically in their rows; small x padding keeps
	   them readable and aligned with the header/totals columns */
	.items-table tbody tr:not(.subtotal-row):not(.grand-row) td {
		padding: 0 2mm;
	}

	/* Client 2026-11-09: compact item rows (mirrors the PDF's ITEM_ROW_HEIGHT); 2026-11-16:
	   13pt ≈ 4.6mm so the signature keeps its bottom clearance on full tables.
	   Spacer rows stay 9mm so they absorb the freed space */
	.items-table tbody tr:not(.spacer-row):not(.subtotal-row):not(.grand-row) td {
		height: 4.6mm;
	}

	.items-table .number {
		text-align: right;
		white-space: nowrap;
	}

	/* Total rows: bordered block (client, 2026-11) — top rule, shared rule, and a bottom rule */
	.subtotal-row td,
	.grand-row td {
		border-top: 1px solid #000;
	}

	/* Client 2026-11-09: the totals rows read as clean label/amount lines — no internal
	   vertical dividers, only the table's outer edges */
	.subtotal-row td,
	.grand-row td {
		border-left: none;
		border-right: none;
	}

	.subtotal-row td:first-child,
	.grand-row td:first-child {
		border-left: 1px solid #000;
	}

	.subtotal-row td:last-child,
	.grand-row td:last-child {
		border-right: 1px solid #000;
	}

	/* The row above SUB-TOTAL carries a transparent bottom (Tailwind util, !important in
	   @layer utilities); with collapsed borders its color wins the shared 1px slot and would
	   erase the totals block's top rule. Layered !important beats unlayered !important, so
	   this rule must sit in an earlier layer (components) to force the shared rule. */
	@layer components {
		tr:has(+ .subtotal-row) td {
			border-bottom: 1px solid #000 !important;
		}
	}

	.grand-row td {
		border-bottom: 1px solid #000;
	}

	.warranty {
		margin-top: 8mm;
	}

	.warranty h3 {
		margin: 0 0 2mm;
		text-align: center;
		font-size: 12px;
	}

	.warranty p {
		margin: 0;
		font-size: 10px;
		line-height: 1.45;
		text-align: justify;
	}

	.signatures {
		display: grid;
		grid-template-columns: 1fr 1fr;
		margin-top: 8mm;
	}

	.sig {
		width: 60mm;
	}

	.sig-line {
		border-top: 1px solid #000;
		margin-bottom: 2mm;
	}

	.sig p {
		margin: 0;
		font-size: 11px;
	}

	.sig strong {
		font-size: 11px;
	}

	.sig-left {
		justify-self: start;
	}

	.sig-right {
		justify-self: end;
	}

	.sig-center {
		grid-column: 1 / -1;
		justify-self: center;
	}

	@media print {
		:global(body) {
			background: #fff;
		}

		:global(main) {
			max-width: none !important;
			height: auto !important;
			padding: 0 !important;
		}

		:global(.overflow-y-auto) {
			height: auto !important;
			overflow: visible !important;
		}

		:global(main > section) {
			display: block !important;
		}

		.no-print {
			display: none !important;
		}

		.receipt-page {
			max-width: none;
			min-height: 0;
			padding: 0;
		}
	}
</style>
