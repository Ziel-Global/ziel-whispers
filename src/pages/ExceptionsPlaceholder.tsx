import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";

/**
 * Foundation PR Route Stub for `/exceptions` (Registered in App.tsx during E2-T01).
 * Developer B replaces this component's implementation in Module B3 (E2-T11)
 * without needing to modify src/App.tsx.
 */
export default function ExceptionsPlaceholderPage() {
  return (
    <div className="p-6 max-w-3xl mx-auto">
      <Card className="p-8 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">
          Exceptions &amp; Missed Logs Reconciliation
        </h1>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          This route is registered as part of the v1.4 Foundation PR. The Pending Monitoring,
          Missed Logs Queue, and Reconciliation Review UI will be connected here in Module B3.
        </p>
      </Card>
    </div>
  );
}
