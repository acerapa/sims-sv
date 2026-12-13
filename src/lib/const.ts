import type { PaperFormat } from "./types/global";

export const UserRoles = {
	ADMIN: 'admin',
	CASHIER: 'cashier',
	INVENTORY_MANAGER: 'inventory-manager',
	SALES_PERSON: 'sales-person'
};

export const SalesOrderStatus = {
	OPEN: 'open',
	PARTIALLY_INVOICED: 'partially_invoiced',
	CANCELLED: 'cancelled',
	INVOICED: 'invoiced'
};

export const SalesChannel = {
	POS: 'pos',
	MANUAL: 'manual'
};

export const InvoicePaymentType = {
	CASH: 'cash',
	CHECK: 'check',
	BANK_TRANSFER: 'bank_transfer'
};

export const WalkInCustomerName = 'Walk-in Customer';

export const FixAssetUser = {
	TECHNICIAN: 'technician',
	CASHIER: 'cashier',
	INVENTORY: 'inventory',
	MANAGER: 'manager',
	ACCOUNTING: 'accounting',
	AUDIT: 'audit'
};

// pdf related const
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
export const BOTTOM_MARGIN = 48;
export const PAGE_MARGINS = [30, 30, 30, BOTTOM_MARGIN];
// Content width of a 612pt page at the 30pt side margins — the footer rule spans it
export const FOOTER_RULE_W = 552;
// Page heights in pt (letter and legal are both 612pt wide — only height changes)
export const PAGE_HEIGHT_PT: Record<PaperFormat, number> = { letter: 792, legal: 1008 };
// The signature block keeps this much room above the footer band (client 2026-11-16:
// signatures printed clipped when the table filled the page)
export const SIG_CLEARANCE = 20;
// Empty filler rows stretch the items table so the warranty + signatures close the page
// (client 2026-10-30). Spec height 26 (≈9mm) renders 5pt taller — default cell padding
// (2+2) plus the shared 1pt border — so the filler count must divide by the rendered size
export const FILLER_ROW_SPEC = 26;
export const FILLER_ROW_HEIGHT = FILLER_ROW_SPEC + 5;
// Probe square size/margin: 1.7pt is a size no other element uses, so the rendered
// position is findable in the raw page stream
export const PROBE_MARKER_W = 1.7;
export const PROBE_MARKER_MARGIN = 5;
// The probe square is the only 1.7pt rect in the document — find it in the raw stream
export const PROBE_MARKER_RE = /([\d.]+)\s+([\d.]+)\s+1\.7\s+1\.7\s+re/g;
