import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function UploadPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Upload Invoices</h1>
      <Card>
        <CardHeader>
          <CardTitle>Drag & Drop</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex min-h-[300px] items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/25">
            <div className="text-center">
              <p className="text-lg font-medium">
                Drop PDF files here or click to browse
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Supports .pdf files up to 50MB each
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
