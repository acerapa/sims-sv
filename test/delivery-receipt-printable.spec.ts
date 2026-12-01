import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import { openAndPrint, openPdfInNewTab } from '../src/lib/utils/pdf';
import pdfMake from 'pdfmake/build/pdfmake';
import {
	buildDrDocDefinition,
	buildDrPdf,
	drFillerCount,
	formatDateShort,
	WARRANTY_TEXT,
	type DeliveryReceiptOrder,
	type DrPaperFormat
} from '../src/routes/customers/sales-orders/[id]/print/pdf';

type DrNode = ReturnType<typeof buildDrDocDefinition>;

// ── docDefinition tree walkers (the builder is a pure function — assert on it) ──

function isStructural(value: unknown): boolean {
	return value != null && typeof value === 'object';
}

function collectTexts(node: unknown): string[] {
	if (node == null || typeof node === 'function') return [];
	if (typeof node === 'string') return [node];
	if (Array.isArray(node)) return node.flatMap(collectTexts);
	if (typeof node === 'object') {
		const obj = node as Record<string, unknown>;
		const own = typeof obj.text === 'string' ? [obj.text] : [];
		return [...own, ...Object.values(obj).filter(isStructural).flatMap(collectTexts)];
	}
	return [];
}

function collectImages(node: unknown): string[] {
	if (node == null || typeof node === 'function') return [];
	if (Array.isArray(node)) return node.flatMap(collectImages);
	if (typeof node === 'object') {
		const obj = node as Record<string, unknown>;
		const own = typeof obj.image === 'string' ? [obj.image] : [];
		return [...own, ...Object.values(obj).filter(isStructural).flatMap(collectImages)];
	}
	return [];
}

function findTable(
	node: unknown,
	match: (table: Record<string, unknown>) => boolean
): Record<string, unknown> | undefined {
	const walk = (current: unknown): Record<string, unknown> | undefined => {
		if (current == null || typeof current === 'function') return undefined;
		if (Array.isArray(current)) {
			for (const entry of current) {
				const found = walk(entry);
				if (found) return found;
			}
			return undefined;
		}
		if (typeof current === 'object') {
			const obj = current as Record<string, unknown>;
			const table = obj.table as Record<string, unknown> | undefined;
			if (table && typeof table === 'object' && match(table)) return table;
			for (const value of Object.values(obj)) {
				const found = walk(value);
				if (found) return found;
			}
		}
		return undefined;
	};
	return walk(node);
}

function bodyOf(table: Record<string, unknown>): Record<string, unknown>[][] {
	return table.body as Record<string, unknown>[][];
}

function cellTexts(table: Record<string, unknown>, row: number): string[] {
	return bodyOf(table)[row].flatMap(collectTexts);
}

// ── render helpers (pdfmake embeds subset fonts, so text asserts run on the docDefinition;
// the buffer is only checked for format, page size, and page count) ──

function renderBuffer(doc: DrNode): Promise<Uint8Array> {
	return pdfMake.createPdf(doc).getBuffer();
}

function pageCount(buffer: Uint8Array): number {
	return (
		Buffer.from(buffer)
			.toString('latin1')
			.match(/\/Type\s*\/Page[^s]/g) ?? []
	).length;
}

// Uncompressed render for raw content-stream inspection (pdfmake embeds subset fonts, so
// line asserts read the drawn geometry rather than the text)
async function rawStream(doc: DrNode): Promise<string> {
	const copy = doc as unknown as Record<string, unknown>;
	copy.compress = false;
	const buffer = await pdfMake.createPdf(copy).getBuffer();
	return Buffer.from(buffer).toString('latin1');
}

// Distinct y's of full-content-width (≈552pt) horizontal rules above the footer band. The
// items table is the only other full-width line source — the footer rule is excluded by the
// y cut and the name box / reference grid are narrower — so this isolates the items table's
// row rules. pdfmake draws each rule as one `x y m` / `x y l` segment pair per column span.
function itemsTableRuleYs(raw: string, pageHeight: number): number[] {
	const spans = new Map<number, { min: number; max: number }>();
	let pending: [number, number] | null = null;
	for (const line of raw.split('\n')) {
		if (line.endsWith(' m')) {
			const [x, y] = line.split(' ');
			pending = [Number(x), Number(y)];
		} else if (line.endsWith(' l') && pending) {
			const x2 = Number(line.split(' ')[0]);
			const y2 = Number(line.split(' ')[1]);
			if (Math.abs(pending[1] - y2) < 0.01 && pending[1] < pageHeight - 80) {
				const y = Math.round(pending[1] * 10) / 10;
				const span = spans.get(y) ?? { min: Infinity, max: -Infinity };
				span.min = Math.min(span.min, pending[0], x2);
				span.max = Math.max(span.max, pending[0], x2);
				spans.set(y, span);
			}
			pending = null;
		}
	}
	return [...spans.entries()].filter(([, s]) => s.max - s.min >= 540).map(([y]) => y);
}

// The builder's stretch is measured by rendering the final doc with a 1.7pt white square
// after the last element (uncompressed stream) and reading the square's position back —
// pdfmake draws path ops in top-origin page space, so the rect's y is already top-origin
const END_MARKER = {
	canvas: [{ type: 'rect', x: 0, y: 0, w: 1.7, h: 1.7, color: '#fff' }],
	margin: [0, 5, 0, 0]
};

async function renderedContentBottom(
	order: DeliveryReceiptOrder,
	format: DrPaperFormat
): Promise<number> {
	const fillerCount = await drFillerCount(order, format);
	const doc = buildDrDocDefinition(order, format, undefined, fillerCount) as unknown as Record<
		string,
		unknown
	>;
	doc.compress = false;
	doc.content = [...(doc.content as unknown[]), END_MARKER];
	const buffer = await pdfMake.createPdf(doc).getBuffer();
	const raw = Buffer.from(buffer).toString('latin1');
	const marker = [...raw.matchAll(/([\d.]+)\s+([\d.]+)\s+1\.7\s+1\.7\s+re/g)].pop();
	if (!marker) throw new Error('end marker not found in rendered stream');
	return Number(marker[2]) - 5;
}

function makeOrder(overrides: Partial<DeliveryReceiptOrder> = {}): DeliveryReceiptOrder {
	return {
		id: 7,
		date_ordered: new Date('2026-07-10T12:00:00'),
		total_cost: '1999602.30',
		customer: { name: 'ACME Corp', address: '123 Main St, Calbayog' },
		staff: { name: 'John Doe' },
		items: [
			{
				quantity: 2,
				unit_price: '100.00',
				total_price: '200.00',
				serial_number: 'SN-1',
				product: { sales_description: 'Widget' },
				package: undefined
			},
			{
				quantity: 1,
				unit_price: '33.00',
				total_price: '33.00',
				serial_number: null,
				product: undefined,
				package: { name: 'Kit' }
			},
			{
				quantity: 5,
				unit_price: '9.99',
				total_price: '49.95',
				serial_number: undefined,
				product: { sales_description: null },
				package: { name: null }
			}
		],
		...overrides
	};
}

// n identical line items — page-break studies
function items(n: number): DeliveryReceiptOrder['items'] {
	return Array.from({ length: n }, (_, i) => ({
		quantity: 1,
		unit_price: '1.00',
		total_price: '1.00',
		serial_number: null,
		product: { sales_description: `Item ${i + 1}` },
		package: undefined
	}));
}

describe('buildDrDocDefinition — paper size', () => {
	it('defaults to letter portrait', () => {
		expect(buildDrDocDefinition(makeOrder()).pageSize).toBe('LETTER');
	});

	it('builds a legal page when requested', () => {
		expect(buildDrDocDefinition(makeOrder(), 'legal').pageSize).toBe('LEGAL');
	});

	it('renders a 612x792 letter page', async () => {
		const buffer = await renderBuffer(buildDrDocDefinition(makeOrder(), 'letter'));
		expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
		expect(Buffer.from(buffer).toString('latin1')).toMatch(/MediaBox \[0 0 612 792\]/);
	});

	it('renders a 612x1008 legal page', async () => {
		const buffer = await renderBuffer(buildDrDocDefinition(makeOrder(), 'legal'));
		expect(Buffer.from(buffer).toString('latin1')).toMatch(/MediaBox \[0 0 612 1008\]/);
	});
});

describe('buildDrDocDefinition — company header', () => {
	it('renders the letterhead (name, address, D.R title) — not the report-brand header', () => {
		const text = collectTexts(buildDrDocDefinition(makeOrder()).content);
		expect(text).toContain('RAM TECH VENTURES INC.');
		expect(text).toContain('BARTOLOME BLDG., MAGSAYSAY ST. BLVD.');
		expect(text).toContain('BRGY. EAST AWANG POB.,');
		expect(text).toContain('CALBAYOG CITY, SAMAR');
		expect(text).toContain('D.R');
		expect(text).not.toContain('Sales, Accounts Payables & Inventory');
	});

	it('embeds the logo when a data URL is provided and omits it otherwise', () => {
		const logo = 'data:image/jpeg;base64,QUJD';
		expect(collectImages(buildDrDocDefinition(makeOrder(), 'letter', logo).content)).toEqual([
			logo
		]);
		expect(collectImages(buildDrDocDefinition(makeOrder()).content)).toEqual([]);
	});
});

describe('buildDrDocDefinition — reference grid (DATE / S.O. NO. / P.O. NO. / REP)', () => {
	const gridOf = (order: DeliveryReceiptOrder) =>
		findTable(buildDrDocDefinition(order).content, (t) => (t.widths as unknown[]).length === 2)!;

	it('renders the four labels with their values', () => {
		const table = gridOf(makeOrder());
		const body = bodyOf(table);
		expect(body[0].flatMap(collectTexts)).toEqual(['DATE', 'S.O. NO.']);
		expect(body[1].flatMap(collectTexts)).toEqual(['Jul 10, 2026', '7']);
		expect(body[2].flatMap(collectTexts)).toEqual(['P.O. NO.', 'REP']);
		expect(body[3].flatMap(collectTexts)).toEqual(['', 'John Doe']);
	});

	it('keeps P.O. NO. blank — this receipt has no purchase-order reference', () => {
		expect(bodyOf(gridOf(makeOrder()))[3][0]).toMatchObject({ text: '' });
	});

	it('falls back to an empty REP when staff is missing', () => {
		expect(bodyOf(gridOf(makeOrder({ staff: undefined })))[3][1]).toMatchObject({ text: '' });
	});
});

describe('buildDrDocDefinition — Name/Address box', () => {
	const boxOf = (order: DeliveryReceiptOrder) =>
		findTable(buildDrDocDefinition(order).content, (t) => JSON.stringify(t.widths) === '[260]')!;

	it('renders the customer name and address under the box title', () => {
		const body = bodyOf(boxOf(makeOrder()));
		expect(collectTexts(body[0])).toContain('Name/Address');
		const content = collectTexts(body[1]);
		expect(content).toContain('ACME Corp');
		expect(content).toContain('123 Main St, Calbayog');
	});

	it('handles a missing customer with no crash', () => {
		const doc = buildDrDocDefinition(makeOrder({ customer: null }));
		const text = collectTexts(doc.content);
		expect(text).toContain('Name/Address');
		expect(text).toContain('—');
	});
});

describe('buildDrDocDefinition — items table', () => {
	const itemsTableOf = (order: DeliveryReceiptOrder) =>
		findTable(
			buildDrDocDefinition(order).content,
			(t) => JSON.stringify(t.widths) === '["*",120,40,55,70]'
		)!;

	it('renders the D.R. column set', () => {
		const table = itemsTableOf(makeOrder());
		const body = bodyOf(table);
		expect(cellTexts(table, 0)).toEqual(['ITEM DESCRIPTION', 'SERIAL NO.', 'QTY', 'UP', 'TOTAL']);
		expect(body.length).toBe(1 + 3 + 2); // header + 3 items + SUB-TOTAL + TOTAL AMOUNT
	});

	it('renders name falling back package -> sales_description -> dash', () => {
		const table = itemsTableOf(makeOrder());
		expect(cellTexts(table, 1)).toEqual(['Widget', 'SN-1', '2', '100.00', '200.00']);
		expect(cellTexts(table, 2)).toEqual(['Kit', '', '1', '33.00', '33.00']);
		expect(cellTexts(table, 3)).toEqual(['—', '', '5', '9.99', '49.95']);
	});

	it('renders item money bare — the Php prefix stays only on the totals rows (no peseta glyph)', () => {
		const doc = buildDrDocDefinition(makeOrder());
		const body = bodyOf(itemsTableOf(makeOrder()));
		expect(body.slice(1, 3).flatMap((row) => collectTexts(row))).not.toContain('Php');
		expect(collectTexts(doc.content)).toContain('100.00');
		expect(collectTexts(doc.content)).not.toContain('₱');
	});

	it('computes SUB-TOTAL from item total_price and prints order.total_cost as-is', () => {
		const table = itemsTableOf(makeOrder());
		const body = bodyOf(table);
		const subtotalRow = cellTexts(table, body.length - 2);
		const totalRow = cellTexts(table, body.length - 1);
		expect(subtotalRow).toContain('SUB-TOTAL');
		expect(subtotalRow).toContain('Php 282.95'); // 200 + 33 + 49.95
		expect(totalRow).toContain('TOTAL AMOUNT');
		expect(totalRow).toContain('Php 1,999,602.30');
	});

	it('formats amounts with two decimals and thousands separators', () => {
		const order = makeOrder({
			items: [
				{
					quantity: 1,
					unit_price: '999999.99',
					total_price: '999999.99',
					serial_number: null,
					product: { sales_description: 'Big item' },
					package: undefined
				}
			]
		});
		const body = bodyOf(itemsTableOf(order));
		expect(body[1].flatMap(collectTexts)).toContain('999,999.99');
		expect(body[2].flatMap(collectTexts)).toContain('Php 999,999.99');
	});

	it('coerces nullish prices to zero', () => {
		const order = makeOrder({
			items: [
				{
					quantity: 1,
					unit_price: null,
					total_price: undefined,
					serial_number: null,
					product: { sales_description: 'Cheap' },
					package: undefined
				}
			]
		});
		const body = bodyOf(itemsTableOf(order));
		expect(body[1].flatMap(collectTexts)).toEqual(['Cheap', '', '1', '0.00', '0.00']);
		expect(body[2].flatMap(collectTexts)).toContain('Php 0.00');
	});

	it('handles an empty receipt: header and totals rows only', () => {
		const table = itemsTableOf(makeOrder({ items: [] }));
		const body = bodyOf(table);
		expect(body.length).toBe(3);
		expect(body[1].flatMap(collectTexts)).toContain('SUB-TOTAL');
		expect(body[2].flatMap(collectTexts)).toContain('TOTAL AMOUNT');
	});

	it('renders every line for a long receipt', () => {
		const doc = buildDrDocDefinition(makeOrder({ items: items(15) }));
		const body = bodyOf(itemsTableOf(makeOrder({ items: items(15) })));
		expect(body.length).toBe(15 + 3);
		const text = collectTexts(doc.content);
		for (let i = 1; i <= 15; i++) expect(text).toContain(`Item ${i}`);
	});
});

describe('buildDrDocDefinition — items table row lines (lineless items area)', () => {
	// The header bar is the table's top edge + the rule under the header row; the totals
	// block is the three rules around SUB-TOTAL / TOTAL AMOUNT
	it('rules only the header bar and the totals block — item rows draw no row lines', async () => {
		for (const [format, pageHeight] of [
			['letter', 792],
			['legal', 1008]
		] as const) {
			const raw = await rawStream(buildDrDocDefinition(makeOrder(), format));
			expect(itemsTableRuleYs(raw, pageHeight), format).toHaveLength(5);
		}
	});

	it('filler rows stretch the table without adding row lines of their own', async () => {
		const order = makeOrder();
		const plain = itemsTableRuleYs(
			await rawStream(buildDrDocDefinition(order, 'letter', undefined, 0)),
			792
		);
		const stretched = itemsTableRuleYs(
			await rawStream(buildDrDocDefinition(order, 'letter', undefined, 4)),
			792
		);
		expect(stretched).toHaveLength(plain.length);
	});

	it('an empty receipt keeps all four of its rules (header bar + totals block)', async () => {
		const raw = await rawStream(buildDrDocDefinition(makeOrder({ items: [] }), 'letter'));
		expect(itemsTableRuleYs(raw, 792)).toHaveLength(4);
	});
});

describe('drFillerCount — stretch the table so warranty + signatures close the page (client 2026-10-30)', () => {
	it('adds filler rows for short lists and none for genuinely long ones', async () => {
		expect(await drFillerCount(makeOrder({ items: items(1) }))).toBeGreaterThan(0);
		expect(await drFillerCount(makeOrder({ items: items(60) }))).toBe(0);
	});

	it('stretches short lists farther on legal than on letter', async () => {
		const order = makeOrder({ items: items(3) });
		expect(await drFillerCount(order, 'legal')).toBeGreaterThan(
			await drFillerCount(order, 'letter')
		);
	});

	it('uses fewer fillers as the item list grows', async () => {
		expect(await drFillerCount(makeOrder({ items: items(10) }))).toBeLessThan(
			await drFillerCount(makeOrder({ items: items(1) }))
		);
	});

	it('anchors the content bottom near the page bottom for any short list, letter and legal', async () => {
		for (const [format, pageHeight] of [
			['letter', 792],
			['legal', 1008]
		] as const) {
			const targetBottom = pageHeight - 48 - 20; // footer band + signature clearance
			const bottoms: number[] = [];
			for (const n of [1, 3, 5]) {
				const bottom = await renderedContentBottom(makeOrder({ items: items(n) }), format);
				// one filler row of quantization tolerance (filler rows render 31pt)
				expect(bottom, `${format} n=${n}`).toBeLessThanOrEqual(targetBottom);
				expect(bottom, `${format} n=${n}`).toBeGreaterThan(targetBottom - 31);
				bottoms.push(bottom);
			}
			// short lists land at (nearly) the same spot — the table absorbs the space
			expect(Math.max(...bottoms) - Math.min(...bottoms), format).toBeLessThan(31);
		}
	});
});

describe('buildDrPdf — rendering (Node smoke)', () => {
	it('keeps a typical 3-item order on one letter page', async () => {
		const blob = await buildDrPdf(makeOrder());
		expect(blob.type).toBe('application/pdf');
		expect(blob.size).toBeGreaterThan(1000);
		expect(pageCount(await renderBuffer(buildDrDocDefinition(makeOrder())))).toBe(1);
	});

	it('keeps a 30-item order on one legal page', async () => {
		const order = makeOrder({ items: items(30) });
		expect(pageCount(await renderBuffer(buildDrDocDefinition(order, 'legal')))).toBe(1);
	});

	it('flows a 40-item order onto a second page, losing nothing', async () => {
		const order = makeOrder({ items: items(40) });
		const doc = buildDrDocDefinition(order);
		expect(pageCount(await renderBuffer(doc))).toBeGreaterThanOrEqual(2);
		const text = collectTexts(doc.content);
		for (let i = 1; i <= 40; i++) expect(text).toContain(`Item ${i}`);
		expect(text).toContain('BRANCH MANAGER');
	});

	it('paginates wrapped item names without dropping lines', async () => {
		const wrapped =
			'Sed maximus sit amet urna vitae aliquam. Sed fringilla, magna non malesuada dignissim, ' +
			'quam enim mollis tellus, non faucibus purus tellus a ipsum. ';
		const order = makeOrder({
			items: items(3)!.map(() => ({
				quantity: 1,
				unit_price: '27615.50',
				total_price: '74084.00',
				serial_number: 'FAKE',
				product: { sales_description: wrapped },
				package: undefined
			})),
			total_cost: '157020'
		});
		const buffer = await renderBuffer(buildDrDocDefinition(order));
		expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
		expect(
			collectTexts(buildDrDocDefinition(order).content).filter((t) => t === wrapped)
		).toHaveLength(3);
	});
});

describe('buildDrDocDefinition — warranty', () => {
	it('renders the FOR WARRANTY SERVICE heading and the verbatim client copy', () => {
		const text = collectTexts(buildDrDocDefinition(makeOrder()).content);
		expect(text).toContain('FOR WARRANTY SERVICE:');
		expect(text).toContain(WARRANTY_TEXT);
	});
});

describe('buildDrDocDefinition — signatures', () => {
	it('renders three signature blocks: Inventory, Received By, Branch Manager', () => {
		const text = collectTexts(buildDrDocDefinition(makeOrder()).content);
		expect(text.filter((t) => t === 'SIGNATURE OVER PRINTED NAME')).toHaveLength(3);
		expect(text).toContain('INVENTORY');
		expect(text).toContain('RECEIVED BY');
		expect(text).toContain('BRANCH MANAGER');
	});
});

describe('buildDrDocDefinition — footer', () => {
	it('renders the report footer (Generated on + Page x of y)', () => {
		const footer = buildDrDocDefinition(makeOrder()).footer;
		const first = collectTexts(footer({ currentPage: 1, pagesCount: 1 }));
		expect(first).toContain('Page 1 of 1');
		expect(first.some((t) => t.startsWith('Generated on '))).toBe(true);
		const third = collectTexts(footer({ currentPage: 3, pagesCount: 3 }));
		expect(third).toContain('Page 3 of 3');
	});
});

describe('formatDateShort', () => {
	it('formats as a short US date', () => {
		expect(formatDateShort(new Date('2026-07-10T12:00:00'))).toBe('Jul 10, 2026');
	});

	it('returns empty for missing values', () => {
		expect(formatDateShort(null)).toBe('');
		expect(formatDateShort('')).toBe('');
		expect(formatDateShort(undefined)).toBe('');
	});
});

describe('openPdfInNewTab — no embedded auto-print (house rule: user prints from the browser)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('opens a blob: URL in a new tab', async () => {
		const opened: string[] = [];
		vi.stubGlobal('window', { open: (uri: string) => opened.push(uri) });

		const blob = await buildDrPdf(makeOrder());
		openPdfInNewTab(blob);

		expect(opened).toHaveLength(1);
		expect(opened[0]).toMatch(/^blob:/);
	});

	it('autoPrint makes the new tab print once the PDF has loaded', () => {
		vi.useFakeTimers();
		try {
			const printed: string[] = [];
			let tab: { onload: (() => void) | null; focus: () => void; print: () => void } | undefined;
			vi.stubGlobal('window', {
				open: () => {
					tab = { onload: null, focus: () => {}, print: () => printed.push('print') };
					return tab;
				}
			});

			openPdfInNewTab(new Blob(['pdf']), true);
			expect(printed).toHaveLength(0); // not before the PDF has loaded
			tab?.onload?.(); // the tab finished loading the PDF
			vi.advanceTimersByTime(400); // past the viewer's attach delay
			expect(printed).toHaveLength(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('by default the tab stays quiet — the house rule', () => {
		vi.useFakeTimers();
		try {
			const printed: string[] = [];
			let tab: { onload: (() => void) | null; print: () => void } | undefined;
			vi.stubGlobal('window', {
				open: () => {
					tab = { onload: null, print: () => printed.push('print') };
					return tab;
				}
			});

			openPdfInNewTab(new Blob(['pdf']));
			tab?.onload?.();
			vi.advanceTimersByTime(400);
			expect(printed).toHaveLength(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it('the generated PDF carries no /Print open action', async () => {
		const buffer = await renderBuffer(buildDrDocDefinition(makeOrder()));
		expect(Buffer.from(buffer).toString('latin1')).not.toContain('/N /Print');
	});
});

describe('openAndPrint — jsPDF reports keep the no-auto-print behavior', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('opens the PDF tab without embedding a /Print action in the doc', () => {
		const opened: string[] = [];
		vi.stubGlobal('window', { open: (uri: string) => opened.push(uri) });
		const doc = new jsPDF({ unit: 'pt' });

		openAndPrint(doc);

		const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
		expect(opened).toHaveLength(1);
		expect(opened[0]).toMatch(/^blob:/);
		expect(raw).not.toContain('/N /Print');
	});
});
