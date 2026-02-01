export interface DashboardStats {
  total_invoices: number;
  total_invoices_change: number;
  processed_today: number;
  pending_review: number;
  total_amount: number;
  total_amount_change: number;
  avg_processing_time: number;
  avg_processing_time_change: number;
}

export interface RecentInvoice {
  id: string;
  invoice_id: string;
  vendor: string;
  date: string;
  amount: number;
  confidence: "high" | "medium" | "low";
  status: "Verified" | "Needs Review" | "Exported";
}

export type ProcessingHistoryStatus = "Exported" | "Draft" | "Failed";

export interface ProcessingHistoryRecord {
  id: string;
  invoice_id: string;
  vendor: string;
  invoice_date: string;
  processed_at: string;
  amount: number;
  confidence: "high" | "medium" | "low";
  status: ProcessingHistoryStatus;
  destination: string | null;
}
