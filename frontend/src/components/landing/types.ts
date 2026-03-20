export interface LandingPlan {
  id: string;
  display_name: string;
  price_cents: number;
  features: string[];
  monthly_invoice_limit: number;
  payment_price_id: string | null;
}
