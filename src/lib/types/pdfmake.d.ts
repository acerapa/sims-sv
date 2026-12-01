// Minimal typings for pdfmake 0.3's UMD builds — the package ships no .d.ts.
// Only the surface used by src/routes/customers/sales-orders/[id]/print/pdf.ts.
declare module 'pdfmake/build/pdfmake' {
	export interface PdfRender {
		getBuffer(): Promise<Uint8Array>;
		getBlob(): Promise<Blob>;
		getBase64(): Promise<string>;
		getDataUrl(): Promise<string>;
		download(filename?: string): Promise<void>;
		open(win?: Window): Promise<void>;
	}

	export interface PdfMake {
		addVirtualFileSystem(vfs: Record<string, string | { data: string; encoding?: string }>): void;
		addFonts(fonts: unknown): void;
		setUrlAccessPolicy(accept: (url: string) => boolean): void;
		setLocalAccessPolicy(accept: (path: string) => boolean): void;
		createPdf(docDefinition: unknown): PdfRender;
	}

	const pdfMake: PdfMake;
	export default pdfMake;
}

declare module 'pdfmake/build/vfs_fonts' {
	const vfs: Record<string, string>;
	export default vfs;
}
