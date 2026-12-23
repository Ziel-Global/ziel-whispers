import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  Clock,
  DollarSign,
  FileText,
  History,
  Layers,
  Search,
  Shield,
  Star,
  Target,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BLUEPRINT_REPORTS_REGISTRY } from "@/lib/reports/reportDefinitions";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import {
  loadReportHistory,
  type GeneratedReportHistoryItem,
} from "@/components/reports/ReportGeneratorModal";

const FAV_STORAGE_KEY = "ziel_favorite_reports_v1";

function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

function getReportIcon(id: string, category: string) {
  if (id.includes("ATTENDANCE")) return Clock;
  if (id.includes("LEAVE")) return Calendar;
  if (id.includes("PROFIT") || id.includes("FINANC")) return DollarSign;
  if (id.includes("SKILL")) return Users;
  if (id.includes("CLIENT")) return Building2;
  if (id.includes("HEATMAP") || id.includes("ALLOC")) return Layers;
  if (category === "executive") return BarChart3;
  if (category === "compliance") return Shield;
  if (category === "delivery") return Target;
  if (category === "project") return Briefcase;
  return FileText;
}

interface CatalogReportTabProps {
  onSelectReport: (reportId: string) => void;
}

export function CatalogReportTab({ onSelectReport }: CatalogReportTabProps) {
  const { t } = useTranslation(["reports", "common"]);
  const features = useTenantFeatures();
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [favorites, setFavorites] = useState<Set<string>>(loadFavorites);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<GeneratedReportHistoryItem[]>(
    loadReportHistory
  );

  useEffect(() => {
    const syncHistory = () => setHistoryItems(loadReportHistory());
    window.addEventListener("ziel-report-history-updated", syncHistory);
    return () =>
      window.removeEventListener("ziel-report-history-updated", syncHistory);
  }, []);

  const availableReports = features.attendanceReportsOnly
    ? BLUEPRINT_REPORTS_REGISTRY.filter((r) => r.id === "REPORT_08_ATTENDANCE")
    : BLUEPRINT_REPORTS_REGISTRY;

  const toggleFavorite = (id: string, title: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      const added = !next.has(id);
      if (added) next.add(id);
      else next.delete(id);
      try {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore storage errors
      }
      toast.success(added ? `Added "${title}" to favourites` : `Removed "${title}" from favourites`);
      return next;
    });
  };

  const filteredReports = availableReports.filter((r) => {
    if (!features.attendanceReportsOnly) {
      if (categoryFilter === "favourites" && !favorites.has(r.id)) return false;
      if (
        categoryFilter !== "all" &&
        categoryFilter !== "favourites" &&
        r.category !== categoryFilter
      ) {
        return false;
      }
    }
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      const locTitle = t(`reports:blueprints.${r.id}.title`, { defaultValue: r.title }).toLowerCase();
      const locDesc = t(`reports:blueprints.${r.id}.description`, { defaultValue: r.description }).toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        locTitle.includes(q) ||
        locDesc.includes(q) ||
        r.code.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-3.5">
      {/* Toolbar — Exact HTML reportPage() Report library bar */}
      {!features.attendanceReportsOnly && (
        <div className="zr-card zr-table-toolbar">
          <div className="zr-searchbox">
            <Search className="h-3.5 w-3.5" />
            <input
              type="search"
              placeholder="Search reports..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <select
            aria-label="Category"
            className="zr-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All categories</option>
            <option value="executive">Executive</option>
            <option value="workforce">People &amp; Workforce</option>
            <option value="project">Projects</option>
            <option value="delivery">Delivery</option>
            <option value="compliance">Compliance</option>
            <option value="favourites">Favourites ({favorites.size})</option>
          </select>

          <span className="zr-spacer" />

          <button
            type="button"
            className="zr-btn sm"
            onClick={() => {
              setHistoryItems(loadReportHistory());
              setHistoryOpen(true);
            }}
          >
            <History className="h-3.5 w-3.5" />
            Report history
          </button>
        </div>
      )}

      {/* 3-Column Report Library Cards */}
      <div className="zr-report-grid">
        {filteredReports.length > 0 ? (
          filteredReports.map((report) => {
            const Icon = getReportIcon(report.id, report.category);
            const title = t(`reports:blueprints.${report.id}.title`, {
              defaultValue: report.title,
            });
            const desc = t(`reports:blueprints.${report.id}.description`, {
              defaultValue: report.description,
            });
            const catLabel = t(`reports:categories.${report.category}`, {
              defaultValue: report.category,
            });
            const isFav = favorites.has(report.id);

            return (
              <article
                key={report.id}
                className={`zr-report-card cat-${report.category}`}
              >
                <div className="zr-report-card-top">
                  <div className="zr-report-icon">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="zr-report-heading">
                    <span className="zr-report-category">
                      <i />
                      {catLabel}
                    </span>
                    <h3>{title}</h3>
                  </div>
                  <button
                    type="button"
                    className={`zr-report-fav ${isFav ? "is-favourite" : ""}`}
                    aria-label={isFav ? "Remove favourite" : "Add favourite"}
                    aria-pressed={isFav}
                    title={isFav ? "Remove favourite" : "Add favourite"}
                    onClick={() => toggleFavorite(report.id, title)}
                  >
                    <Star className="h-4 w-4" />
                  </button>
                </div>

                <p className="zr-report-desc">{desc}</p>

                <div className="zr-report-footer">
                  <span className="zr-report-format">
                    <FileText className="h-3.5 w-3.5" />
                    {report.defaultFormat.toUpperCase()} · {report.columns.length} fields
                  </span>
                  <button
                    type="button"
                    className="zr-report-generate"
                    onClick={() => onSelectReport(report.id)}
                  >
                    Generate
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })
        ) : (
          <div className="zr-card col-span-full py-12 text-center">
            <FileText className="h-6 w-6 text-[#9a9ca2] mx-auto mb-2" />
            <p className="text-[13px] font-semibold text-[#222225]">
              No matching reports
            </p>
            <p className="text-[11.5px] text-[#737579] mt-1">
              Try a different search term or category.
            </p>
          </div>
        )}
      </div>

      {/* Report History Modal — Exact HTML reportHistory() */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent
          overlayClassName="zr-dialog-overlay"
          className="zr-page max-w-[520px] w-[92vw] p-0 overflow-hidden bg-white border border-[#ebe7e4]"
        >
          <DialogHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
            <DialogTitle className="text-[16px] font-semibold text-[#222225]">
              Report history
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#737579]">
              Recently generated and exported reports
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-4 max-h-[360px] overflow-y-auto">
            {historyItems.length > 0 ? (
              <div className="divide-y divide-[#f2f0ee]">
                {historyItems.map((item) => (
                  <div key={item.id} className="zr-list-row">
                    <span className="zr-ico-box orange">
                      <FileText className="h-3.5 w-3.5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <h4 className="truncate">{item.name}</h4>
                      <small className="block truncate">
                        {item.date} · {item.range} · {item.department}
                      </small>
                    </div>
                    <span className="zr-pill green">
                      <span className="zr-pill-dot" />
                      {item.format}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center">
                <FileText className="h-6 w-6 mx-auto text-[#9a9ca2] mb-2" />
                <p className="text-[13px] font-semibold text-[#222225]">
                  No reports generated
                </p>
                <p className="text-[12px] text-[#737579] mt-0.5">
                  Generated reports will appear here.
                </p>
              </div>
            )}
          </div>

          <div className="px-6 py-3.5 border-t border-[#f0ece9] flex justify-end bg-[#fbfaf8]">
            <button
              type="button"
              className="zr-btn"
              onClick={() => setHistoryOpen(false)}
            >
              Close
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
