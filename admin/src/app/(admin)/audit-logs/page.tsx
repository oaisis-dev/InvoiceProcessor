import { getAuditLogs } from "@/lib/queries/audit-logs";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; orgId?: string; action?: string }>;
}) {
  const params = await searchParams;
  const page = Number(params.page ?? "1");

  const { data: logs, total } = await getAuditLogs({
    orgId: params.orgId,
    action: params.action,
    page,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">
          Audit Logs
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Cross-organization activity log
        </p>
      </div>

      <div className="rounded-[var(--radius-lg)] border border-[var(--border-glass)] bg-[var(--bg-card)] shadow-[var(--shadow-card)] backdrop-blur-md">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-[var(--border-table)] hover:bg-transparent">
              <TableHead>Timestamp</TableHead>
              <TableHead>Organization</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Resource</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-[var(--text-secondary)]">
                  No audit logs found.
                </TableCell>
              </TableRow>
            ) : (
              logs.map((log) => (
                <TableRow
                  key={log.id}
                  className="border-b border-[var(--border-table)]/50"
                >
                  <TableCell className="text-sm text-[var(--text-secondary)]">
                    {formatDateTime(log.created_at)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {log.org_name ?? "--"}
                  </TableCell>
                  <TableCell className="text-sm text-[var(--text-secondary)]">
                    {log.user_email ?? "System"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{log.action}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-[var(--text-secondary)]">
                    {log.resource_type}
                    {log.resource_id ? ` (${log.resource_id.slice(0, 8)}...)` : ""}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Pagination total={total} />
    </div>
  );
}
