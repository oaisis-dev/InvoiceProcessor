export interface OrgAuthContext {
  org_id: string;
  user_id: string;
  role: string;
}

export interface AdminAuthContext {
  admin_id: string;
  email: string;
  display_name?: string | null;
  permissions: string[];
}
