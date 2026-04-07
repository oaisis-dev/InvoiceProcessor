import { proxyToBackendApi } from "@/lib/api/backend-api";

export async function GET() {
  return proxyToBackendApi("/api/org/notifications/unread-count");
}
