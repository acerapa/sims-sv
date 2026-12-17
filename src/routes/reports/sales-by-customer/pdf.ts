import type { SalesByCustomer } from '#lib/server/db/queries/reports/sales-by-customer.ts';
import { loadLogoDataUrl, printBlob } from '#lib/utils/pdf.ts';
import pdfMake from 'pdfmake/build/pdfmake';
import vfsFonts from 'pdfmake/build/vfs_fonts';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';

pdfMake.addVirtualFileSystem(vfsFonts);

const MARGIN_X = 40;
const MARGIN_TOP = 40;
const MARGIN_BOTTOM = 130;

const COLOR_DARK = '#111827';
const COLOR_MUTED = '#6B7280';

const COMPANY = {
	name: 'RAM TECH VENTURES INC.',
	addressLines: [
		'BARTOLOME BLDG., MAGSAYSAY ST. BLVD.',
		'BRGY. EAST AWANG POB.,',
		'CALBAYOG CITY, SAMAR'
	]
};

const REPORT_TITLE = 'DAILY SALES REPORT';
const REPORT_SUBTITLE = 'Sales by Customer — Detail';

type Orientation = 'portrait' | 'landscape';
type Alignment = 'left' | 'center' | 'right';

export type ReportOptions = {
	rows: SalesByCustomer[];
	dateFrom: Date;
	dateTo: Date;
	orientation?: Orientation;
};

const formatMoney = (amount: number) =>
	amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (date: Date) =>
	date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const rowTotal = (row: SalesByCustomer) => Number(row.item_quantity) * Number(row.item_price);

const sumTotals = (rows: SalesByCustomer[]) => rows.reduce((sum, row) => sum + rowTotal(row), 0);

async function loadLogoOrNull() {
	try {
		return await loadLogoDataUrl();
	} catch {
		return null;
	}
}

function buildCompanyHeader(logoDataUrl: string | null, isPortrait: boolean): Content {
	const [addressFirst, ...addressRest] = COMPANY.addressLines;

	return {
		columns: [
			logoDataUrl ? { width: 50, image: logoDataUrl, fit: [45, 45] } : { width: 50, text: '' },
			{
				width: 'auto',
				stack: [
					{ text: COMPANY.name, bold: true, fontSize: 12 },
					{ text: addressFirst, bold: true, fontSize: 7, margin: [0, 4, 0, 0] },
					...addressRest.map((line): Content => ({ text: line, bold: true, fontSize: 7 }))
				]
			},
			{
				width: '*',
				alignment: 'center',
				text: REPORT_TITLE,
				bold: true,
				fontSize: isPortrait ? 14 : 16,
				margin: [0, 12, 0, 0]
			},
			{ width: isPortrait ? 0 : 140, text: '' }
		]
	};
}

function buildSubtitleBar(dateFrom: Date, dateTo: Date): Content {
	return {
		margin: [0, 12, 0, 8],
		table: {
			widths: ['*', 'auto'],
			body: [
				[
					{
						text: REPORT_SUBTITLE,
						bold: true,
						fontSize: 9,
						margin: [2, 3, 0, 3]
					},
					{
						text: `${formatDate(dateFrom)} – ${formatDate(dateTo)}`,
						bold: true,
						alignment: 'right',
						margin: [0, 3, 2, 3]
					}
				]
			]
		},
		layout: {
			hLineWidth: () => 0.85,
			vLineWidth: () => 0,
			hLineColor: () => COLOR_DARK
		}
	};
}

const headerCell = (text: string, alignment: Alignment = 'left'): Content => ({
	text,
	bold: true,
	alignment,
	margin: [0, 3, 0, 3]
});

const bodyRow = (row: SalesByCustomer): Content[] => [
	{ text: row.customer_name, margin: [0, 2, 8, 2] },
	{ text: row.item_name, margin: [0, 2, 8, 2] },
	{ text: row.item_serial_number, alignment: 'center', margin: [0, 2, 0, 2] },
	{ text: String(row.item_quantity), alignment: 'right', margin: [0, 2, 0, 2] },
	{ text: formatMoney(Number(row.item_price)), alignment: 'right', margin: [8, 2, 0, 2] },
	{ text: formatMoney(rowTotal(row)), alignment: 'right', margin: [8, 2, 0, 2] }
];

function buildItemsTable(rows: SalesByCustomer[]): Content {
	return {
		margin: [0, 4, 0, 0],
		table: {
			headerRows: 1,
			widths: ['auto', '*', '*', 'auto', 'auto', 'auto'],
			body: [
				[
					headerCell('NAME'),
					headerCell('ITEM DESCRIPTION'),
					headerCell('SERIAL NO.', 'center'),
					headerCell('QTY', 'right'),
					headerCell('UP', 'right'),
					headerCell('TOTAL', 'right')
				],
				...rows.map(bodyRow)
			]
		},
		layout: 'noBorders'
	};
}

function buildPageNumber(currentPage: number, pageCount: number): Content {
	return {
		text: `Page ${currentPage} of ${pageCount}`,
		alignment: 'right',
		fontSize: 7,
		color: COLOR_MUTED,
		margin: [0, 0, 0, 10]
	};
}

function buildGrandTotal(grandTotal: number): Content {
	const lineWidth = 80;

	return {
		columns: [
			{ width: '*', text: '' },
			{ width: 'auto', text: 'GRAND TOTAL:', noWrap: true, margin: [0, 6, 12, 0] },
			{
				width: lineWidth,
				stack: [
					{
						canvas: [
							{ type: 'line', x1: 0, y1: 0, x2: lineWidth, y2: 0, lineWidth: 0.5 },
							{ type: 'line', x1: 0, y1: 3, x2: lineWidth, y2: 3, lineWidth: 0.5 }
						]
					},
					{ text: formatMoney(grandTotal), alignment: 'right', margin: [0, 3, 0, 0] }
				]
			}
		]
	};
}

const signatureLayout = {
	hLineWidth: () => 0.5,
	vLineWidth: () => 0,
	paddingLeft: () => 0,
	paddingRight: () => 0,
	paddingTop: () => 3,
	paddingBottom: () => 0
};

const signature = (label: string, offsetTop = 0): Content => ({
	width: '*',
	margin: [0, offsetTop, 0, 0],
	table: {
		widths: ['*'],
		body: [
			[
				{
					text: label,
					fontSize: 8,
					color: COLOR_MUTED,
					alignment: 'center',
					border: [false, true, false, false]
				}
			]
		]
	},
	layout: signatureLayout
});

function buildSignatures(): Content {
	const hierarchyOffset = 16;

	return {
		margin: [0, 30, 0, 0],
		columnGap: 24,
		columns: [
			signature('INVENTORY'),
			signature('BRANCH MANAGER', hierarchyOffset),
			signature('CASHIER')
		]
	};
}

function buildFooter(currentPage: number, pageCount: number, grandTotal: number): Content {
	const isLastPage = currentPage === pageCount;

	return {
		margin: [MARGIN_X, 0, MARGIN_X, 0],
		stack: [...(isLastPage ? [buildGrandTotal(grandTotal), buildSignatures()] : [])]
	};
}

export async function buildPdf({
	rows,
	dateFrom,
	dateTo,
	orientation = 'portrait'
}: ReportOptions) {
	const logoDataUrl = (await loadLogoOrNull()) as string | null;
	console.log(rows);
	const grandTotal = sumTotals(rows);
	const isPortrait = orientation === 'portrait';

	const docDefinition: TDocumentDefinitions = {
		pageSize: 'LETTER',
		pageOrientation: orientation,
		pageMargins: [MARGIN_X, MARGIN_TOP, MARGIN_X, MARGIN_BOTTOM],
		defaultStyle: { fontSize: 8.5 },
		content: [
			buildCompanyHeader(logoDataUrl, isPortrait),
			buildSubtitleBar(dateFrom, dateTo),
			buildItemsTable(rows)
		],
		footer: (currentPage: number, pageCount: number) =>
			buildFooter(currentPage, pageCount, grandTotal)
	};

	const blob = await pdfMake.createPdf(docDefinition).getBlob();
	printBlob(blob);
}
