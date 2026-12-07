"use client";

import { Fragment } from "react";
import { usePathname } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { useActiveCompanyId } from "@/lib/activeCompany";

export default function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const companyId = useActiveCompanyId(useAuthStore((state) => state.user?.id));
  
  // Auth paths where sidebar & navbar should be hidden. /change-password
  // belongs here even though the person is signed in: the server refuses
  // every other screen until they have chosen one, so a sidebar full of
  // links that all bounce back here is an offer we cannot keep.
  const authPaths = [
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/change-password",
  ];
  
  if (authPaths.includes(pathname)) {
    return <>{children}</>;
  }
  
  // Another company picked: the open screen starts again for it. The menu
  // and the top bar are the same for every company, so they stay.
  return (
    <DashboardLayout>
      <Fragment key={companyId}>{children}</Fragment>
    </DashboardLayout>
  );
}
