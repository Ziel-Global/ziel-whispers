import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  Table2,
} from "lucide-react";
import { toast } from "sonner";
import { exportToCSV } from "@/lib/exportEngine";

export interface ZrDataTableColumn<T> {
  key: string;
  label: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  exportValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

export interface ZrDataTableFilter<T> {
  key: string;
  label: string;
  allLabel: string;
  options: string[];
  getValue: (row: T) => string;
}

interface ZrDataTableProps<T extends { id: string }> {
  rows: T[];
  columns: ZrDataTableColumn<T>[];
  filters?: ZrDataTableFilter<T>[];
  searchPlaceholder?: string;
  searchPredicate?: (row: T, query: string) => boolean;
  exportFilename?: string;
  defaultPageSize?: number;
  emptyTitle?: string;
  emptySubtitle?: string;
  toolbarExtra?: React.ReactNode;
  onRowClick?: (row: T) => void;
}

export function ZrDataTable<T extends { id: string }>({
  rows,
  columns,
  filters = [],
  searchPlaceholder = "Search records...",
  searchPredicate,
  exportFilename = "Ziel_One_Export.csv",
  defaultPageSize = 10,
  emptyTitle = "No matching records",
  emptySubtitle = "Try changing your search or filters.",
  toolbarExtra,
  onRowClick,
}: ZrDataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [activeFilters, setActiveFilters] = useState<Record<string, string>>({});
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [compact, setCompact] = useState(false);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = rows.filter((row) => {
      if (q) {
        if (searchPredicate) {
          if (!searchPredicate(row, q)) return false;
        } else {
          const joined = Object.values(row)
            .filter((v) => typeof v === "string" || typeof v === "number")
            .join(" ")
            .toLowerCase();
          if (!joined.includes(q)) return false;
        }
      }
      for (const f of filters) {
        const selected = activeFilters[f.key];
        if (selected && selected !== f.allLabel && f.getValue(row) !== selected) {
          return false;
        }
      }
      return true;
    });

    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        out = out.slice().sort((a, b) => {
          const av = col.sortValue ? col.sortValue(a) : (a as any)[sortKey];
          const bv = col.sortValue ? col.sortValue(b) : (b as any)[sortKey];
          if (typeof av === "number" && typeof bv === "number") {
            return (av - bv) * sortDir;
          }
          return String(av ?? "").localeCompare(String(bv ?? "")) * sortDir;
        });
      }
    }
    return out;
  }, [rows, query, searchPredicate, filters, activeFilters, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pageRows = filtered.slice(startIndex, startIndex + pageSize);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 1 ? -1 : 1));
    } else {
      setSortKey(key);
      setSortDir(1);
    }
  };

  const handleExport = () => {
    if (!filtered.length) {
      toast.info("No records available to export.");
      return;
    }
    const exportCols = columns.filter((c) => c.exportValue);
    const data = filtered.map((row) => {
      const obj: Record<string, string | number> = {};
      exportCols.forEach((c) => {
        obj[c.label] = c.exportValue!(row);
      });
      return obj;
    });
    exportToCSV(data, exportFilename);
    toast.success(`Exported ${filtered.length} records to CSV.`);
  };

  const handleReset = () => {
    setQuery("");
    setActiveFilters({});
    setPage(1);
  };

  // Build pagination numbers matching Ziel_One_Admin_Redesign.html pageButtons()
  const pageNums = useMemo(() => {
    const nums = new Set<number>([1, totalPages, safePage - 1, safePage, safePage + 1]);
    if (safePage <= 3) {
      nums.add(2);
      nums.add(3);
      nums.add(4);
    }
    if (safePage >= totalPages - 2) {
      nums.add(totalPages - 1);
      nums.add(totalPages - 2);
    }
    return Array.from(nums)
      .filter((n) => n >= 1 && n <= totalPages)
      .sort((a, b) => a - b);
  }, [safePage, totalPages]);

  return (
    <section className="zr-card overflow-hidden">
      <div className="zr-table-toolbar">
        <div className="zr-searchbox">
          <Search className="h-3.5 w-3.5" />
          <input
            type="search"
            placeholder={searchPlaceholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {filters.map((f) => (
          <select
            key={f.key}
            aria-label={f.label}
            className="zr-select"
            value={activeFilters[f.key] || f.allLabel}
            onChange={(e) => {
              setActiveFilters((prev) => ({ ...prev, [f.key]: e.target.value }));
              setPage(1);
            }}
          >
            <option value={f.allLabel}>{f.allLabel}</option>
            {f.options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ))}

        {toolbarExtra}

        <span className="zr-spacer" />

        <button type="button" className="zr-btn sm" onClick={handleExport}>
          <Download className="h-3.5 w-3.5" />
          Export
        </button>

        <button
          type="button"
          className={`zr-icon-btn ${compact ? "active" : ""}`}
          title="Toggle row density"
          aria-label="Toggle row density"
          aria-pressed={compact}
          onClick={() => setCompact((v) => !v)}
        >
          <Table2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="overflow-x-auto">
        {pageRows.length > 0 ? (
          <table className={`zr-table ${compact ? "compact" : ""}`}>
            <thead>
              <tr>
                {columns.map((col) => {
                  const isSorted = sortKey === col.key;
                  return (
                    <th
                      key={col.key}
                      className={col.sortable ? "sortable" : undefined}
                      onClick={col.sortable ? () => handleSort(col.key) : undefined}
                    >
                      <span className="zr-th-inner">
                        <span>{col.label}</span>
                        {col.sortable &&
                          (isSorted ? (
                            sortDir === 1 ? (
                              <ArrowUp className="h-3 w-3 zr-th-sort-icon active" />
                            ) : (
                              <ArrowDown className="h-3 w-3 zr-th-sort-icon active" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 zr-th-sort-icon" />
                          ))}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr
                  key={row.id}
                  className={onRowClick ? "clickable" : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((col) => (
                    <td key={col.key}>{col.render(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="py-10 text-center">
            <p className="text-[13px] font-semibold text-[#222225]">{emptyTitle}</p>
            <p className="text-[11.5px] text-[#737579] mt-1">{emptySubtitle}</p>
            {(query || Object.keys(activeFilters).length > 0) && (
              <button
                type="button"
                className="zr-btn sm mt-3"
                onClick={handleReset}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      <div className="zr-table-footer">
        <div className="zr-table-footer-left">
          <span>
            Showing {filtered.length ? startIndex + 1 : 0}–
            {Math.min(startIndex + pageSize, filtered.length)} of {filtered.length} records
          </span>
          <select
            aria-label="Rows per page"
            className="zr-select"
            style={{ height: 30, minWidth: 64 }}
            value={String(pageSize)}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value="10">10</option>
            <option value="20">20</option>
            <option value="50">50</option>
          </select>
        </div>

        <div className="zr-pager">
          <button
            type="button"
            className="zr-page-num"
            title="Previous page"
            aria-label="Previous page"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          {pageNums.map((n, idx) => (
            <span key={n} className="inline-flex items-center gap-1">
              {idx > 0 && n - pageNums[idx - 1] > 1 && (
                <span className="px-1 text-[#9a9ca2]">…</span>
              )}
              <button
                type="button"
                className={`zr-page-num ${n === safePage ? "active" : ""}`}
                aria-label={`Page ${n}`}
                aria-current={n === safePage ? "page" : undefined}
                onClick={() => setPage(n)}
              >
                {n}
              </button>
            </span>
          ))}

          <button
            type="button"
            className="zr-page-num"
            title="Next page"
            aria-label="Next page"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
