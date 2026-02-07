import type { components } from "@/types/api-contracts";

export type ApiMeta = components["schemas"]["ApiMeta"];
export type PaginationMeta = components["schemas"]["PaginationMeta"];

export type DashboardStats = components["schemas"]["DashboardStats"];
export type InvoiceSummary = components["schemas"]["InvoiceSummary"];
export type InvoiceDetail = components["schemas"]["InvoiceDetail"];
export type ProcessingHistoryRecord =
  components["schemas"]["ProcessingHistoryRecord"];
export type InvoiceStatus = components["schemas"]["InvoiceStatus"];
export type InvoiceStatusPayload =
  components["schemas"]["InvoiceStatusPayload"];
export type UploadResult = components["schemas"]["UploadResult"];
export type UploadResultItem = components["schemas"]["UploadResultItem"];

export type ApiResponse<T> = {
  data: T;
  meta?: ApiMeta | null;
};
