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
