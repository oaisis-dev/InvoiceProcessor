/**
 * Re-export the OCR service client from @invoiceprocessor/invoice.
 *
 * The canonical implementation lives in the invoice package.
 * This file exists so existing imports from within worker-invoice
 * continue to resolve.
 */

export type {
	OcrServicePort,
	ParseAndExtractRequest,
	ParseAndExtractResponse,
} from "@invoiceprocessor/invoice";
export { OcrServiceClient } from "@invoiceprocessor/invoice";
