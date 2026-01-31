import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function ProcessingHistoryPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Processing History</h1>
      <Card>
        <CardHeader>
          <CardTitle>Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Timeline view of all processing runs will be implemented here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
