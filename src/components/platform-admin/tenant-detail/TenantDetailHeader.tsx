import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, AlertTriangle, CheckCircle2, RotateCw, Layers, Clock } from "lucide-react";
import { TenantDetails } from "@/components/platform-admin/InspectTenantModal";

interface TenantDetailHeaderProps {
  tenant: TenantDetails;
  isUpdatingStatus: boolean;
  isRefetching: boolean;
  onRefresh: () => void;
  onToggleStatus: () => void;
}

export function TenantDetailHeader({
  tenant,
  isUpdatingStatus,
  isRefetching,
  onRefresh,
  onToggleStatus,
}: TenantDetailHeaderProps) {
  const navigate = useNavigate();
  const isSuspended = tenant.status === "suspended";
  const isAttendanceOnly = tenant.feature_mode === "attendance_only";

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <Button
          variant="outline"
          size="icon"
          onClick={() => navigate("/super-admin/tenants")}
          className="h-9 w-9 shrink-0 rounded-lg"
          title="Back to Tenants"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>

        {tenant.logo_url ? (
          <img
            src={tenant.logo_url}
            alt={tenant.name}
            className="w-11 h-11 rounded-xl object-contain border bg-white p-1 shrink-0"
          />
        ) : (
          <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center font-bold text-primary text-base shrink-0">
            {tenant.name.slice(0, 2).toUpperCase()}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
              {tenant.name}
            </h1>
            <Badge
              variant="outline"
              className={
                tenant.status === "active"
                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30 text-[10px] font-bold"
                  : tenant.status === "suspended"
                  ? "bg-rose-500/10 text-rose-600 border-rose-500/30 text-[10px] font-bold"
                  : "bg-amber-500/10 text-amber-600 border-amber-500/30 text-[10px] font-bold"
              }
            >
              {tenant.status.toUpperCase()}
            </Badge>
            <Badge
              variant="secondary"
              className={
                isAttendanceOnly
                  ? "bg-amber-500/10 text-amber-700 border border-amber-500/20 text-[10px] font-semibold gap-1"
                  : "bg-blue-500/10 text-blue-700 border border-blue-500/20 text-[10px] font-semibold gap-1"
              }
            >
              {isAttendanceOnly ? (
                <>
                  <Clock className="w-3 h-3" /> Attendance Only
                </>
              ) : (
                <>
                  <Layers className="w-3 h-3" /> All Features
                </>
              )}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground font-mono mt-0.5 truncate">
            /{tenant.slug}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isRefetching}
          className="h-9 gap-1.5 text-xs"
        >
          <RotateCw className={`w-3.5 h-3.5 ${isRefetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>

        {isSuspended ? (
          <Button
            size="sm"
            onClick={onToggleStatus}
            disabled={isUpdatingStatus}
            className="h-9 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isUpdatingStatus ? "Activating…" : "Activate Workspace"}
          </Button>
        ) : (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="destructive"
                size="sm"
                disabled={isUpdatingStatus}
                className="h-9 gap-1.5 text-xs"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Suspend Workspace
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Suspend {tenant.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Suspending this workspace immediately blocks all users in{" "}
                  <strong>{tenant.name}</strong> from accessing the application until reactivated.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={onToggleStatus}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  Suspend Workspace
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}
