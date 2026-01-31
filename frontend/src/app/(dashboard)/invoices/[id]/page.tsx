import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Invoice Review</h1>
      <p className="text-muted-foreground">Invoice ID: {id}</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>PDF Viewer</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              Original PDF will be rendered here.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Extracted Data</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              Editable data table with confidence highlighting will be here.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
