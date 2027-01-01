import type { CSSProperties } from "react";
import type { AiIconName } from "./types";

interface AiIconProps {
  name: AiIconName;
  size?: "sm" | "md" | "lg";
  className?: string;
  style?: CSSProperties;
}

export function AiIcon({ name, size = "md", className = "", style }: AiIconProps) {
  const sizeClass =
    size === "sm" ? "ziel-ai-icon-sm" : size === "lg" ? "ziel-ai-icon-lg" : "";

  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`ziel-ai-icon ${sizeClass} ${className}`.trim()}
      style={style}
    >
      {renderPaths(name)}
    </svg>
  );
}

function renderPaths(name: AiIconName) {
  switch (name) {
    case "ai-mono":
      return (
        <>
          <path d="M12 2.5c.9 5 3.1 7.2 8.1 8.1-5 .9-7.2 3.1-8.1 8.1-.9-5-3.1-7.2-8.1-8.1 5-.9 7.2-3.1 8.1-8.1Z" />
          <path d="M19.5 15.5v5M17 18h5" strokeWidth="1.4" />
        </>
      );
    case "search":
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4 4" />
        </>
      );
    case "mic":
      return (
        <>
          <rect x="9" y="3" width="6" height="12" rx="3" />
          <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6" />
        </>
      );
    case "spark":
      return (
        <>
          <path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2Z" />
          <path d="m19 2 1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z" strokeWidth="1.3" />
        </>
      );
    case "user":
      return (
        <>
          <circle cx="12" cy="7" r="3.5" />
          <path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" />
        </>
      );
    case "users":
      return (
        <>
          <circle cx="9" cy="7" r="3.5" />
          <path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2M16 4a3.5 3.5 0 0 1 0 7M19 13a5 5 0 0 1 3 5v3" />
        </>
      );
    case "clock":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l4 2" />
        </>
      );
    case "log":
      return (
        <>
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M9 8h6M9 12h6M9 16h4" />
        </>
      );
    case "calendar":
      return (
        <>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v4M17 3v4M3 10h18M8 15h2M14 15h2" />
        </>
      );
    case "client":
      return (
        <>
          <rect x="4" y="8" width="16" height="13" rx="2" />
          <path d="M9 8V4h6v4M4 13h16M10 13v2h4v-2" />
        </>
      );
    case "folder":
      return (
        <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      );
    case "task":
      return (
        <>
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="m8 12 3 3 5-6M8 6h7" />
        </>
      );
    case "chart":
      return <path d="M3 3v18h18M8 17v-5M13 17V7M18 17v-9" />;
    case "mega":
      return <path d="M3 10h4l12-5v14l-12-5H3zM7 14l2 7h4l-2-5M22 9v6" />;
    case "workflow":
      return (
        <>
          <rect x="8" y="2" width="8" height="5" rx="1.3" />
          <rect x="2" y="17" width="8" height="5" rx="1.3" />
          <rect x="14" y="17" width="8" height="5" rx="1.3" />
          <path d="M12 7v5M6 17v-5h12v5" />
        </>
      );
    case "plus":
      return <path d="M12 5v14M5 12h14" />;
    case "chevron":
      return <path d="m9 18 6-6-6-6" />;
    case "arrow":
      return <path d="M12 19V5m-6 6 6-6 6 6" />;
    case "history":
      return <path d="M3 12a9 9 0 1 1 3 6.7M3 12V5m0 7h7M12 7v5l3 2" />;
    case "message":
      return (
        <>
          <path d="M20 18H9l-5 4V6a3 3 0 0 1 3-3h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2Z" />
          <path d="M8 8h10M8 12h7" />
        </>
      );
    case "check":
      return <path d="m5 12 4 4L19 6" />;
    case "circle-check":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12 3 3 5-6" />
        </>
      );
    case "shield":
      return (
        <>
          <path d="m12 2 8 4v6c0 5-5 8-8 10-3-2-8-5-8-10V6Z" />
          <path d="m8.5 12 2.5 2.5 4.5-5" />
        </>
      );
    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v6M12 7h.01" />
        </>
      );
    case "close":
      return <path d="m6 6 12 12M18 6 6 18" />;
    case "edit":
      return <path d="m4 20 4-1 12-12-3-3L5 16l-1 4ZM14 7l3 3" />;
    case "panel":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M15 4v16" />
        </>
      );
    case "list":
      return <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />;
  }
}
