import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { parseCSVLine } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { formatNumber } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { PROJECT_STATUSES } from "@/lib/constants";

type ParsedRow = {
  name: string;
  description: string;
  start_date: string;
  end_date: string;
  status: string;
  errors: string[];
};

const VALID_STATUSES: readonly string[] = PROJECT_STATUSES;

export function ProjectCSVImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation(["projects", "common"]);
  const { profile } = useAuth();
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [failedImports, setFailedImports] = useState<Array<{ name: string; reason: string }>>([]);
  const queryClient = useQueryClient();

  const validateRow = useCallback(
    (row: Record<string, string>): ParsedRow => {
      const errors: string[] = [];
      const name = row["name"]?.trim() || "";
      const description = row["description"]?.trim() || "";
      const start_date = row["start_date"]?.trim() || "";
      const end_date = row["end_date"]?.trim() || "";
      const status = row["status"]?.trim().toLowerCase() || "active";

      if (!name) errors.push(t("projects:csv.rowErrors.missingName"));
      if (!start_date || isNaN(Date.parse(start_date))) errors.push(t("projects:csv.rowErrors.invalidStartDate"));
      if (end_date && isNaN(Date.parse(end_date))) errors.push(t("projects:csv.rowErrors.invalidEndDate"));
      if (!VALID_STATUSES.includes(status)) errors.push(t("projects:csv.rowErrors.invalidStatus"));

      return { name, description, start_date, end_date, status, errors };
    },
    [t]
  );

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      setRows([]);
      setFailedImports([]);
    }
    onOpenChange(newOpen);
  };

  const handleFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const lines = text.split("\n").filter((l) => l.trim());
      if (lines.length < 2) {
        toast.error(t("projects:csv.emptyFile"));
        return;
      }
      const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
      const parsed = lines.slice(1).map((line) => {
        const values = parseCSVLine(line);
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => (obj[h] = values[i] || ""));
        return validateRow(obj);
      });
      setRows(parsed);
    };
    reader.readAsText(file);
    e.target.value = "";
  }, [t, validateRow]);

  const downloadTemplate = () => {
    const csv = "name,description,start_date,end_date,status\nWebsite Redesign,Redesigning the corporate site,2024-05-01,2024-08-01,active\nMobile App API,Backend API for new mobile app,2024-06-01,,on_hold";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "project_template.csv";
    a.click();
  };

  const handleImport = async () => {
    const valid = rows.filter((r) => r.errors.length === 0);
    if (valid.length === 0) { toast.error(t("projects:csv.noValidRows")); return; }

    setImporting(true);

    let success = 0, failed = 0;
    const failedList: Array<{ name: string; reason: string }> = [];
    
    for (const row of valid) {
      try {
        const { data: project, error } = await supabase.from("projects").insert({
          name: row.name,
          description: row.description || null,
          start_date: row.start_date,
          end_date: row.end_date || null,
          status: row.status,
          created_by: profile?.id,
        }).select("id").single();
        
        if (error) {
          failed++;
          failedList.push({ name: row.name, reason: translateError(error) });
        } else {
          await supabase.from("audit_logs").insert({ 
            actor_id: profile?.id, 
            action: "project.created_via_csv", 
            target_entity: "projects", 
            target_id: project.id 
          });
          success++;
        }
      } catch (err: any) {
        failed++;
        failedList.push({ name: row.name, reason: translateError(err) });
      }
    }
    
    setFailedImports(failedList);
    toast.success(
      failed
        ? t("projects:csv.importedWithFailures", { success: formatNumber(success), failed: formatNumber(failed) })
        : t("projects:csv.importedToast", { success: formatNumber(success) })
    );
    queryClient.invalidateQueries({ queryKey: ["projects"] });
    
    if (failed === 0) {
      setRows([]);
      onOpenChange(false);
    }
    setImporting(false);
  };

  const validCount = rows.filter((r) => r.errors.length === 0).length;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("projects:csv.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex gap-3">
            <Button variant="outline" size="sm" onClick={downloadTemplate}>
              <Download className="h-4 w-4 me-2" />
              {t("projects:csv.downloadTemplate")}
            </Button>
            <label className="cursor-pointer">
              <input type="file" accept=".csv" onChange={handleFile} className="hidden" />
              <Button variant="outline" size="sm" asChild>
                <span><Upload className="h-4 w-4 me-2" />{t("projects:csv.uploadCsv")}</span>
              </Button>
            </label>
          </div>

          {rows.length > 0 && (
            <>
              <p className="text-sm text-muted-foreground">
                {t("projects:csv.summary", {
                  valid: formatNumber(validCount),
                  errors: formatNumber(rows.length - validCount),
                })}
              </p>
              <div className="border rounded-md max-h-[300px] overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("projects:csv.columns.name")}</TableHead>
                      <TableHead>{t("projects:csv.columns.startDate")}</TableHead>
                      <TableHead>{t("projects:csv.columns.endDate")}</TableHead>
                      <TableHead>{t("projects:csv.columns.status")}</TableHead>
                      <TableHead>{t("projects:csv.columns.errors")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r, i) => (
                      <TableRow key={i} className={r.errors.length > 0 ? "bg-destructive/5" : ""}>
                        <TableCell>{r.name}</TableCell>
                        <TableCell>{r.start_date}</TableCell>
                        <TableCell>{r.end_date || "—"}</TableCell>
                        <TableCell>{t(`common:statuses.${r.status}`, { defaultValue: r.status })}</TableCell>
                        <TableCell className="text-destructive text-xs">{r.errors.join(", ") || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {failedImports.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium">{t("projects:csv.failedTitle")}</h4>
              <p className="text-xs text-muted-foreground mb-2">{t("projects:csv.failedDesc")}</p>
              <div className="border rounded-md max-h-[200px] overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("projects:csv.columns.name")}</TableHead>
                      <TableHead>{t("projects:csv.columns.reason")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {failedImports.map((f, i) => (
                      <TableRow key={i} className="bg-destructive/5">
                        <TableCell>{f.name}</TableCell>
                        <TableCell className="text-destructive text-xs">{f.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="flex gap-2 mt-2">
                <Button variant="outline" size="sm" onClick={() => {
                  const csv = "name,reason\n" + failedImports.map(f => `"${f.name}","${f.reason.replace(/"/g,'""')}"`).join("\n");
                  const blob = new Blob([csv], { type: "text/csv" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `failed_project_imports_${new Date().toISOString().slice(0,10)}.csv`;
                  a.click();
                }}>{t("projects:csv.exportFailures")}</Button>
                <Button variant="outline" size="sm" onClick={() => setFailedImports([])}>{t("projects:csv.clearFailures")}</Button>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>{t("common:cancel")}</Button>
          <Button onClick={handleImport} disabled={importing || validCount === 0}>
            {importing ? t("projects:csv.importing") : t("projects:csv.importBtn", { count: formatNumber(validCount) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
