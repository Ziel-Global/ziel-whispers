import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useEffect, useRef } from "react";
import { WorkspaceSuspendedScreen } from "@/components/WorkspaceSuspendedScreen";
import { TenantFeatureKey, useTenantFeatures } from "@/lib/tenantFeatures";

type Props = {
  children: React.ReactNode;
  allowedRoles?: string[];
  requiredFeature?: TenantFeatureKey;
  /** Optional override of allowedRoles when tenant is in attendance-only mode */
  attendanceOnlyRoles?: string[];
};

export function ProtectedRoute({
  children,
  allowedRoles,
  requiredFeature,
  attendanceOnlyRoles,
}: Props) {
  const { session, profile, isSuspended, isSSA, loading } = useAuth();
  const features = useTenantFeatures();
  const location = useLocation();
  const toastShown = useRef(false);

  const effectiveAllowedRoles =
    features.isAttendanceOnly && attendanceOnlyRoles
      ? attendanceOnlyRoles
      : allowedRoles;

  const featureDisabled = !!(
    requiredFeature &&
    !isSSA &&
    !features[requiredFeature]
  );

  // If user is an SSA, they possess universal access to platform views
  const unauthorized = !!(
    effectiveAllowedRoles &&
    profile &&
    !isSSA &&
    !effectiveAllowedRoles.includes(profile.role)
  );

  useEffect(() => {
    if (unauthorized && !toastShown.current) {
      toastShown.current = true;
      toast.error("You do not have access to that page");
    }
  }, [unauthorized]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading…</div>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Intercept suspended workspace before loading any application routes
  if (isSuspended && !isSSA) {
    return <WorkspaceSuspendedScreen />;
  }

  if (location.pathname === "/set-password" && profile && !profile.must_change_password) {
    try {
      const justSet = localStorage.getItem("_zl_just_set_password");
      if (justSet === "1") {
        // allow staying on /set-password until client finishes sign-out
      } else {
        return <Navigate to="/" replace />;
      }
    } catch {
      return <Navigate to="/" replace />;
    }
  }

  if (profile?.must_change_password && location.pathname !== "/set-password") {
    return <Navigate to="/set-password" replace />;
  }

  if (featureDisabled) {
    return <Navigate to="/dashboard" replace />;
  }

  if (unauthorized) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
