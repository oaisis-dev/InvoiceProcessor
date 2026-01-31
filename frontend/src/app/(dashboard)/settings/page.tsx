import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function GeneralSettingsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">General Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>Organization</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Organization name, logo, and preferences will be configured here.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Export Preferences</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Default export format and cloud sheet connection will be configured here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
