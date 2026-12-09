import { Card, CardContent } from "@/components/ui/card";
import { Users, UserCheck, UserMinus, Sliders } from "lucide-react";
import { TenantDetails } from "@/components/platform-admin/InspectTenantModal";

interface TenantOverviewCardsProps {
  tenant: TenantDetails;
}

export function TenantOverviewCards({ tenant }: TenantOverviewCardsProps) {
  const totalUsers = Number(tenant.total_users || 0);
  const activeUsers = Number(tenant.active_users || 0);
  const inactiveUsers = Math.max(0, totalUsers - activeUsers);
  const activePct = totalUsers > 0 ? Math.round((activeUsers / totalUsers) * 100) : 0;
  const isAttendanceOnly = tenant.feature_mode === "attendance_only";

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 shrink-0">
      <Card className="border-border/80 shadow-xs">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Total Accounts
            </p>
            <p className="text-2xl font-bold text-foreground mt-1">{totalUsers}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Provisioned seats</p>
          </div>
          <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
            <Users className="w-5 h-5" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/80 shadow-xs">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Active Members
            </p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{activeUsers}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{activePct}% active rate</p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600">
            <UserCheck className="w-5 h-5" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/80 shadow-xs">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Inactive / Pending
            </p>
            <p className="text-2xl font-bold text-foreground mt-1">{inactiveUsers}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">Deactivated or invited</p>
          </div>
          <div className="p-2.5 rounded-xl bg-muted text-muted-foreground">
            <UserMinus className="w-5 h-5" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/80 shadow-xs">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Feature Mode
            </p>
            <p className="text-lg font-bold text-foreground mt-1 leading-tight">
              {isAttendanceOnly ? "Attendance" : "All Features"}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {isAttendanceOnly ? "Attendance-only workspace" : "Full platform enabled"}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600">
            <Sliders className="w-5 h-5" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
