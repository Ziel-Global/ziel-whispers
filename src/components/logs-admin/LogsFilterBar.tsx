import { useTranslation } from "react-i18next";
import { SearchInput } from "@/components/ui/search-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface LogsFilterBarProps {
  searchQ: string;
  setSearchQ: (q: string) => void;
  selectedDate: string;
  setSelectedDate: (d: string) => void;
  employeeFilter: string;
  setEmployeeFilter: (e: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  employees: Array<{ id: string; full_name: string }>;
}

export function LogsFilterBar({
  searchQ,
  setSearchQ,
  selectedDate,
  setSelectedDate,
  employeeFilter,
  setEmployeeFilter,
  statusFilter,
  setStatusFilter,
  employees,
}: LogsFilterBarProps) {
  const { t } = useTranslation("logs");

  return (
    <div className="flex flex-wrap gap-2.5 items-center shrink-0">
      <SearchInput
        placeholder={t("admin.filters.searchPlaceholder")}
        value={searchQ}
        onChange={(e) => setSearchQ(e.target.value)}
      />

      <input
        type="date"
        value={selectedDate}
        onChange={(e) => setSelectedDate(e.target.value)}
        className="w-[160px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm focus:outline-none"
      />

      <Select value={employeeFilter} onValueChange={setEmployeeFilter}>
        <SelectTrigger className="w-[160px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
          <SelectValue placeholder={t("admin.filters.employee")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("admin.filters.allEmployees")}</SelectItem>
          {employees.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              {e.full_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={statusFilter} onValueChange={setStatusFilter}>
        <SelectTrigger className="w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
          <SelectValue placeholder={t("admin.filters.status")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("admin.filters.allStatus")}</SelectItem>
          <SelectItem value="missed">{t("admin.kpis.missed")}</SelectItem>
          <SelectItem value="added">{t("admin.kpis.added")}</SelectItem>
          <SelectItem value="late">{t("admin.kpis.late")}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
