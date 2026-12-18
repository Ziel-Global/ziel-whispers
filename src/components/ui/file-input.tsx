import * as React from "react";
import { useTranslation } from "react-i18next";
import { FileText, Upload } from "lucide-react";

import { cn } from "@/lib/utils";

export interface FileInputProps extends Omit<React.ComponentProps<"input">, "type"> {
  /** Controlled display name of the selected file. When omitted, tracks the selected file internally. */
  fileName?: string | null;
  /** Label for the file picker button. Defaults to localized "Choose File". */
  buttonLabel?: string;
  /** Placeholder text shown when no file is selected. Defaults to localized "No file chosen". */
  placeholder?: string;
}

const FileInput = React.forwardRef<HTMLInputElement, FileInputProps>(
  ({ className, fileName, buttonLabel, placeholder, disabled, onChange, ...props }, ref) => {
    const { t } = useTranslation("common");
    const [internalFileName, setInternalFileName] = React.useState("");

    const displayName = fileName !== undefined ? (fileName ?? "") : internalFileName;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (fileName === undefined) {
        const files = e.target.files;
        if (!files || files.length === 0) {
          setInternalFileName("");
        } else if (files.length === 1) {
          setInternalFileName(files[0].name);
        } else {
          setInternalFileName(`${files[0].name} (+${files.length - 1})`);
        }
      }
      onChange?.(e);
    };

    const resolvedButtonLabel = buttonLabel ?? t("chooseFile", { defaultValue: "Choose File" });
    const resolvedPlaceholder = placeholder ?? t("noFileChosen", { defaultValue: "No file chosen" });

    return (
      <div
        className={cn(
          "flex items-center gap-3 rounded-lg border border-dashed border-input bg-muted/20 px-3 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring",
          disabled
            ? "cursor-not-allowed opacity-50"
            : "hover:border-primary/50 hover:bg-primary/[0.03]",
          className,
        )}
      >
        <label
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-colors",
            disabled ? "cursor-not-allowed" : "cursor-pointer hover:bg-primary/90",
          )}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{resolvedButtonLabel}</span>
          <input
            ref={ref}
            type="file"
            disabled={disabled}
            onChange={handleChange}
            className="sr-only"
            {...props}
          />
        </label>
        {displayName ? (
          <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
            <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{displayName}</span>
          </div>
        ) : (
          <span className="truncate text-xs text-muted-foreground">{resolvedPlaceholder}</span>
        )}
      </div>
    );
  },
);
FileInput.displayName = "FileInput";

export { FileInput };
