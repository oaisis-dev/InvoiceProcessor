import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function InvoicesPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">All Invoices</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Invoice List</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Searchable, filterable table of all invoices will be implemented here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
