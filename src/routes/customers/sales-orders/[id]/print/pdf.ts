import pdfMake from 'pdfmake/build/pdfmake';
import vfsFonts from 'pdfmake/build/vfs_fonts';
import { formatCurrencyPdf, loadLogoDataUrl, safeNum } from '#lib/utils/pdf.ts';

// The client build ships its default Roboto faces as base64 in an in-memory virtual
// file system — register them once at module load
pdfMake.addVirtualFileSystem(vfsFonts);

type Amount = number | string | null | undefined;

// Supported paper formats for the D.R. — the print page offers a letter/legal toggle
export type DrPaperFormat = 'letter' | 'legal';

export interface DeliveryReceiptItem {
	quantity: number;
	unit_price: Amount;
	total_price: Amount;
	serial_number?: string | null;
	product?: { sales_description?: string | null } | null;
	package?: { name?: string | null } | null;
}

// Structural twin of getSalesOrder (declared locally — no $lib/server import)
export interface DeliveryReceiptOrder {
	id: number;
	date_ordered: Date | string;
	total_cost: Amount;
	customer?: { name?: string | null; address?: string | null } | null;
	staff?: { name?: string | null } | null;
	items?: DeliveryReceiptItem[];
}

// Verbatim client copy — rewording is a client change, not a code fix (spec Note N2)
export const WARRANTY_TEXT =
	"RAM TECH VENTURES INC. is offering a Standard Warranty for it's Major products. " +
	'When seeking diagnose from RAM TECH VENTURES INC. authorized technician, present this ' +
	'warranty delivery slip and a copy of your PROOF OF PURCHASE: Sales Invoice, Delivery Slip, ' +
	'Change Invoice or Office Receipt together with the faulty equipment. During the applicable ' +
	"warranty period, RAM TECH VENTURES INC. at it's parts: PROCESSOR, MOTHERBOARD, RAM, SSD, " +
	'HDD, PRINTER, UPS, MONITOR, POWER SUPPLY, DVR, NVR, ANALOG CAMERA, IP CAMERA, will repair ' +
	'such equipment charge at shipment charge only. Defective equipment, accessories and spare ' +
	'parts shall become RAM TECH VENTURES INC. properly. Replaced equipment and spare parts are ' +
	'warranted for the balance of the applicable warranty period.';

// 30pt form margins all around; the bottom keeps the 48pt report footer band free
const DR_BOTTOM_MARGIN = 48;
const DR_PAGE_MARGINS = [30, 30, 30, DR_BOTTOM_MARGIN];
// Content width of a 612pt page at the 30pt side margins — the footer rule spans it
const DR_FOOTER_RULE_W = 552;
// Page heights in pt (letter and legal are both 612pt wide — only height changes)
const PAGE_HEIGHT_PT: Record<DrPaperFormat, number> = { letter: 792, legal: 1008 };
// The signature block keeps this much room above the footer band (client 2026-11-16:
// signatures printed clipped when the table filled the page)
const DR_SIG_CLEARANCE = 20;
// Empty filler rows stretch the items table so the warranty + signatures close the page
// (client 2026-10-30). Spec height 26 (≈9mm) renders 5pt taller — default cell padding
// (2+2) plus the shared 1pt border — so the filler count must divide by the rendered size
const DR_FILLER_ROW_SPEC = 26;
const DR_FILLER_ROW_HEIGHT = DR_FILLER_ROW_SPEC + 5;
// Probe square size/margin: 1.7pt is a size no other element uses, so the rendered
// position is findable in the raw page stream
const DR_PROBE_MARKER_W = 1.7;
const DR_PROBE_MARKER_MARGIN = 5;
// The probe square is the only 1.7pt rect in the document — find it in the raw stream
const DR_PROBE_MARKER_RE = /([\d.]+)\s+([\d.]+)\s+1\.7\s+1\.7\s+re/g;

export interface DrDocDefinition {
	pageSize: 'LETTER' | 'LEGAL';
	pageMargins: number[];
	defaultStyle: { fontSize: number };
	footer: (data: { currentPage: number; pagesCount: number }) => unknown;
	content: unknown[];
}

// Short date ("Sep 11, 2026") for the DATE cell in the reference grid — shared with
// the on-screen preview for parity
export function formatDateShort(value: Date | string | number | null | undefined): string {
	if (value == null || value === '') return '';
	return new Date(value).toLocaleDateString('en-US', {
		year: 'numeric',
		month: 'short',
		day: 'numeric'
	});
}

// Item rows print bare amounts — the "Php" prefix stays only on the SUB-TOTAL /
// TOTAL AMOUNT rows (client 2026-11)
function plainAmount(value: Amount): string {
	const num = typeof value === 'string' ? parseFloat(value || '0') : (value ?? 0);
	return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function headerSection(order: DeliveryReceiptOrder, logoDataUrl?: string): unknown {
	const columns: unknown[] = [];
	if (logoDataUrl) {
		columns.push({ width: 50, image: logoDataUrl, fit: [45, 45] });
	}
	columns.push({
		width: '*',
		stack: [
			{ text: 'RAM TECH VENTURES INC.', bold: true, fontSize: 12 },
			{
				text: 'BARTOLOME BLDG., MAGSAYSAY ST. BLVD.',
				bold: true,
				fontSize: 7,
				margin: [0, 4, 0, 0]
			},
			{ text: 'BRGY. EAST AWANG POB.,', bold: true, fontSize: 7 },
			{ text: 'CALBAYOG CITY, SAMAR', bold: true, fontSize: 7 }
		]
	});
	columns.push({
		width: 170,
		stack: [
			{ text: 'D.R', bold: true, fontSize: 14, alignment: 'right' },
			{
				margin: [0, 8, 0, 0],
				table: { widths: ['*', '*'], body: referenceGrid(order) }
			}
		]
	});
	return { columns };
}

// 2 rows x 2 cols: DATE / S.O. NO., then P.O. NO. / REP. P.O. NO. stays blank —
// this receipt has no purchase-order reference
function referenceGrid(order: DeliveryReceiptOrder): unknown[][] {
	const label = (text: string) => ({ text, bold: true, alignment: 'center', fontSize: 8 });
	const value = (text: string) => ({ text, alignment: 'center', fontSize: 8 });
	return [
		[label('DATE'), label('S.O. NO.')],
		[value(formatDateShort(order.date_ordered)), value(String(order.id))],
		[label('P.O. NO.'), label('REP')],
		[value(''), value(order.staff?.name || '')]
	];
}

function nameAddressSection(order: DeliveryReceiptOrder): unknown {
	const lines: unknown[] = [{ text: order.customer?.name || '—', bold: true, fontSize: 10 }];
	if (order.customer?.address) lines.push({ text: order.customer.address, fontSize: 9 });
	return {
		margin: [0, 10, 0, 0],
		table: {
			widths: [260],
			// 'auto' content row: a long address grows the box instead of overflowing it
			heights: [14, 'auto'],
			body: [
				[{ text: 'Name/Address', bold: true }],
				[lines.length === 1 ? lines[0] : { stack: lines }]
			]
		}
	};
}

function itemRow(item: DeliveryReceiptItem): unknown[] {
	return [
		{ text: item.package?.name || item.product?.sales_description || '—' },
		{ text: item.serial_number || '' },
		{ text: String(item.quantity), alignment: 'right' },
		{ text: plainAmount(item.unit_price), alignment: 'right' },
		{ text: plainAmount(item.total_price), alignment: 'right' }
	];
}

function fillerRows(count: number): unknown[][] {
	return Array.from({ length: count }, () => ['', '', '', '', '']);
}

function itemsSection(order: DeliveryReceiptOrder, fillerCount: number): unknown {
	const items = order.items ?? [];
	const subtotal = items.reduce((sum, item) => sum + safeNum(item.total_price), 0);
	const headerCell = (text: string) => ({
		text,
		bold: true,
		alignment: 'center',
		margin: [0, 3, 0, 3]
	});
	const totalsRow = (label: string, value: Amount) => [
		{ text: label, bold: true, colSpan: 2 },
		{},
		{ text: formatCurrencyPdf(value), colSpan: 3, alignment: 'right' },
		{},
		{}
	];
	return {
		margin: [0, 15, 0, 0],
		// Lineless items area (matches the on-screen preview): horizontal rules only on the
		// header bar and the SUB-TOTAL / TOTAL AMOUNT block — line 0 is the table top edge,
		// line 1 sits under the header, and the final three lines rule the totals block.
		// pdfmake reads the layout off the content node (sibling of `table`), not off `table` itself
		layout: {
			hLineWidth: (lineIndex: number) =>
				lineIndex <= 1 || lineIndex >= 1 + items.length + fillerCount ? 1 : 0
		},
		table: {
			widths: ['*', 120, 40, 55, 70],
			heights: [
				18,
				...items.map(() => 'auto'),
				...fillerRows(fillerCount).map(() => DR_FILLER_ROW_SPEC),
				14,
				14
			],
			body: [
				[
					headerCell('ITEM DESCRIPTION'),
					headerCell('SERIAL NO.'),
					headerCell('QTY'),
					headerCell('UP'),
					headerCell('TOTAL')
				],
				...items.map(itemRow),
				...fillerRows(fillerCount),
				totalsRow('SUB-TOTAL', subtotal),
				totalsRow('TOTAL AMOUNT', order.total_cost)
			]
		}
	};
}

function warrantySection(): unknown[] {
	return [
		{ text: 'FOR WARRANTY SERVICE:', bold: true, alignment: 'center', margin: [0, 12, 0, 2] },
		{ text: WARRANTY_TEXT, fontSize: 8 }
	];
}

function signatureBlock(role: string): unknown {
	return {
		width: 200,
		stack: [
			{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.5 }] },
			{
				text: 'SIGNATURE OVER PRINTED NAME',
				fontSize: 7,
				alignment: 'center',
				margin: [0, 2, 0, 0]
			},
			{ text: role, fontSize: 6, alignment: 'center' }
		]
	};
}

function signaturesSection(): unknown[] {
	return [
		{
			margin: [20, 35, 20, 0],
			columns: [
				signatureBlock('INVENTORY'),
				{ width: '*', text: '' },
				signatureBlock('RECEIVED BY')
			]
		},
		{
			margin: [0, 30, 0, 0],
			columns: [
				{ width: '*', text: '' },
				signatureBlock('BRANCH MANAGER'),
				{ width: '*', text: '' }
			]
		}
	];
}

function drFooter(): DrDocDefinition['footer'] {
	const generatedOn = new Date().toLocaleString('default', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});
	return (data) => ({
		margin: [30, 0, 30, 18],
		stack: [
			{
				canvas: [
					{
						type: 'line',
						x1: 0,
						y1: 0,
						x2: DR_FOOTER_RULE_W,
						y2: 0,
						lineWidth: 1,
						lineColor: '#ccc'
					}
				]
			},
			{
				margin: [0, 6, 0, 0],
				columns: [
					{ text: `Page ${data.currentPage} of ${data.pagesCount}`, fontSize: 8, color: '#333' },
					{ text: `Generated on ${generatedOn}`, fontSize: 8, color: '#333', alignment: 'right' }
				]
			}
		]
	});
}

export function buildDrDocDefinition(
	order: DeliveryReceiptOrder,
	format: DrPaperFormat = 'letter',
	logoDataUrl?: string,
	fillerCount = 0
): DrDocDefinition {
	return {
		pageSize: format === 'legal' ? 'LEGAL' : 'LETTER',
		pageMargins: DR_PAGE_MARGINS,
		defaultStyle: { fontSize: 8.5 },
		footer: drFooter(),
		content: [
			headerSection(order, logoDataUrl),
			nameAddressSection(order),
			itemsSection(order, fillerCount),
			...warrantySection(),
			...signaturesSection()
		]
	};
}

// pdfmake exposes no layout metrics, so the free space below the content is measured the
// hard way: render the no-filler document with an invisible 1.7pt square after the last
// element (uncompressed stream, so the square's `x y w h re` op is findable in the raw
// bytes) and read its position back out of the page stream
function endProbeMarker(): unknown {
	return {
		canvas: [
			{ type: 'rect', x: 0, y: 0, w: DR_PROBE_MARKER_W, h: DR_PROBE_MARKER_W, color: '#fff' }
		],
		margin: [0, DR_PROBE_MARKER_MARGIN, 0, 0]
	};
}

async function probeRaw(
	order: DeliveryReceiptOrder,
	format: DrPaperFormat,
	logoDataUrl?: string
): Promise<string> {
	const doc = buildDrDocDefinition(order, format, logoDataUrl, 0) as unknown as Record<
		string,
		unknown
	>;
	doc.compress = false;
	doc.content = [...(doc.content as unknown[]), endProbeMarker()];
	const buffer = await pdfMake.createPdf(doc).getBuffer();
	return new TextDecoder('latin1').decode(buffer);
}

// Top-origin Y of the content's bottom edge, or null when the marker was not found.
// (pdfmake draws path ops in top-origin page space, so the rect's y needs no flip —
// only the gap to the last element above the marker is subtracted back out)
function probeMarkerTopOrigin(raw: string): number | null {
	const matches = [...raw.matchAll(DR_PROBE_MARKER_RE)];
	const last = matches[matches.length - 1];
	if (!last) return null;
	return Number(last[2]) - DR_PROBE_MARKER_MARGIN;
}

/**
 * How many empty rows stretch the items table so the warranty + signatures close the
 * page (client 2026-10-30). Long orders that already reach the bottom — or overflow to a
 * second page — get 0 and keep their natural flow.
 */
export async function drFillerCount(
	order: DeliveryReceiptOrder,
	format: DrPaperFormat = 'letter',
	logoDataUrl?: string
): Promise<number> {
	const pageHeight = PAGE_HEIGHT_PT[format];
	const raw = await probeRaw(order, format, logoDataUrl);
	const pages = (raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
	if (pages > 1) return 0;
	const contentBottom = probeMarkerTopOrigin(raw);
	if (contentBottom === null) return 0;
	const free = pageHeight - DR_BOTTOM_MARGIN - DR_SIG_CLEARANCE - contentBottom;
	return free >= DR_FILLER_ROW_HEIGHT ? Math.floor(free / DR_FILLER_ROW_HEIGHT) : 0;
}

export async function buildDrPdf(
	order: DeliveryReceiptOrder,
	format: DrPaperFormat = 'letter'
): Promise<Blob> {
	const logoDataUrl = await loadLogoDataUrl();
	const fillerCount = await drFillerCount(order, format, logoDataUrl);
	return pdfMake.createPdf(buildDrDocDefinition(order, format, logoDataUrl, fillerCount)).getBlob();
}
