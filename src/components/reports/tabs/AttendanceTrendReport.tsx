import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { eachDayOfInterval, format, parseISO, subDays } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { ZrDonutChart, ZrLineChart } from "@/components/shared/ZrCharts";
import { useAuth } from "@/contexts/AuthContext";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { supabase } from "@/integrations/supabase/client";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";

export function AttendanceTrendReport() {
  const { user, tenant } = useAuth();
  const todayPKT = getPKTDateString();
  const startPKT = useMemo(
    () => format(subDays(parseISO(todayPKT), 6), "yyyy-MM-dd"),
    [todayPKT]
  );

  const { data: employees = [], isLoading: loadingUsers } = useQuery({
    queryKey: ["report-att-trend-users", tenant?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, role, status")
        .eq("status", "active")
        .in("role", [...WORKFORCE_ROLES]);
      if (error) throw error;
      return (data || []).filter((u) => isWorkforceMember(u));
    },
  });

  const { data: attendance = [], isLoading: loadingAtt } = useQuery({
    queryKey: ["report-att-trend-rows", tenant?.id, startPKT, todayPKT],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("user_id, date, clock_in")
        .gte("date", startPKT)
        .lte("date", todayPKT);
      if (error) throw error;
      return data || [];
    },
  });

  const { data: todayLeaves = [] } = useQuery({
    queryKey: ["report-att-trend-leaves", tenant?.id, todayPKT],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("user_id")
        .eq("status", "approved")
        .lte("start_date", todayPKT)
        .gte("end_date", todayPKT);
      if (error) return [];
      return data || [];
    },
  });

  const { labels, dailyRates, presentToday, onLeaveToday, absentToday } =
    useMemo(() => {
      const totalEmp = Math.max(1, employees.length);
      const empIdSet = new Set(employees.map((e) => e.id));
      const days = eachDayOfInterval({
        start: parseISO(startPKT),
        end: parseISO(todayPKT),
      });

      const dayLabels: string[] = [];
      const rates: number[] = [];

      days.forEach((d) => {
        const iso = format(d, "yyyy-MM-dd");
        dayLabels.push(format(d, "d MMM"));
        const presentUsers = new Set(
          attendance
            .filter((a) => a.date === iso && a.clock_in && empIdSet.has(a.user_id))
            .map((a) => a.user_id)
        );
        rates.push(Math.min(100, Math.round((presentUsers.size / totalEmp) * 100)));
      });

      const presentSet = new Set(
        attendance
          .filter((a) => a.date === todayPKT && a.clock_in && empIdSet.has(a.user_id))
          .map((a) => a.user_id)
      );
      const leaveSet = new Set(
        todayLeaves
          .filter((l: any) => empIdSet.has(l.user_id) && !presentSet.has(l.user_id))
          .map((l: any) => l.user_id)
      );
      const absentCount = Math.max(
        0,
        employees.length - presentSet.size - leaveSet.size
      );

      return {
        labels: dayLabels,
        dailyRates: rates,
        presentToday: presentSet.size,
        onLeaveToday: leaveSet.size,
        absentToday: absentCount,
      };
    }, [employees, attendance, todayLeaves, startPKT, todayPKT]);

  if (loadingUsers || loadingAtt) {
    return (
      <div className="zr-grid2">
        <Skeleton className="h-[290px] rounded-xl" />
        <Skeleton className="h-[290px] rounded-xl" />
      </div>
    );
  }

  return (
    <div className="zr-grid2">
      <section className="zr-card">
        <div className="zr-card-head">
          <div>
            <h2>Attendance rate</h2>
            <p>Daily percentage over last 7 days</p>
          </div>
        </div>
        <div className="zr-card-body">
          <ZrLineChart
            labels={labels}
            series={[
              {
                name: "Attendance",
                data: dailyRates,
                color: "#ec581f",
                area: true,
              },
            ]}
            max={100}
            suffix="%"
            height={226}
            title="Attendance rate"
          />
        </div>
      </section>

      <section className="zr-card">
        <div className="zr-card-head">
          <div>
            <h2>Attendance distribution</h2>
            <p>Current working day</p>
          </div>
        </div>
        <div className="zr-card-body">
          <ZrDonutChart
            entries={[
              { name: "Present", value: presentToday, color: "#787d7b" },
              { name: "On leave", value: onLeaveToday, color: "#bcb1a5" },
              { name: "Absent", value: absentToday, color: "#ac7773" },
            ]}
            center={employees.length}
            sub="employees"
            size={165}
          />
        </div>
      </section>
    </div>
  );
}
