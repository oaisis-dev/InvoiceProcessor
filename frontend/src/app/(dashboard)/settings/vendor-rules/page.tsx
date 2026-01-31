import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function VendorRulesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Vendor Rules</h1>
      <Card>
        <CardHeader>
          <CardTitle>Configured Vendors</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Per-vendor field mappings and category overrides will be managed here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
