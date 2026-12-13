import { PAGE_MARGINS } from '#lib/const.ts';
import { loadLogoDataUrl } from '#lib/utils/pdf.ts';
import pdfMake from 'pdfmake/build/pdfmake';
import vfsFonts from 'pdfmake/build/vfs_fonts';

pdfMake.addVirtualFileSystem(vfsFonts);

const headerCell = (text: string, alignment: 'left' | 'center' | 'right' = 'left') => ({
	text,
	bold: true,
	alignment,
	margin: [0, 3, 0, 3]
});

export async function buildPdf() {
	const logoDataUrl = await loadLogoDataUrl();

	return pdfMake
		.createPdf({
			pageSize: 'LETTER',
			pageMargins: PAGE_MARGINS,
			defaultStyle: { fontSize: 8.5 },
			content: [
				{
					columns: [
						{ width: 50, image: logoDataUrl, fit: [45, 45] },
						{
							width: 'auto',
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
						},
						{
							width: '*',
							alignment: 'center',
							text: 'DAILY SALES REPORT',
							bold: true,
							fontSize: 16,
							margin: [0, 12, 0, 0]
						},
						{
							width: 140,
							text: ''
						}
					]
				},
				{
					margin: [0, 12, 0, 8],
					table: {
						widths: ['*', 'auto'],
						body: [
							[
								{
									text: 'Sales by Customer — Detail',
									bold: true,
									fontSize: 9,
									alignment: 'left',
									margin: [2, 3, 0, 3]
								},
								{
									text: 'October 23, 2026 –October 23,2026',
									bold: true,
									fontSize: 8.5,
									alignment: 'right',
									margin: [0, 3, 2, 3]
								}
							]
						]
					},
					layout: {
						hLineWidth: (rowIndex) => (rowIndex === 0 || rowIndex === 1 ? 0.85 : 0),
						vLineWidth: () => 0,
						hLineColor: () => '#111827'
					}
				},
				{
					margin: [0, 4, 0, 0],
					table: {
						headerRows: 1,
						widths: ['*', '*', 'auto', 'auto', 'auto', 'auto'],
						body: [
							[
								headerCell('NAME', 'left'),
								headerCell('ITEM DESCRIPTION', 'left'),
								headerCell('SERIAL NO.', 'center'),
								headerCell('QTY', 'right'),
								headerCell('UP', 'right'),
								headerCell('TOTAL', 'right')
							]
						]
					},
					layout: 'noBorders'
				}
			]
		})
		.open(window);
}
