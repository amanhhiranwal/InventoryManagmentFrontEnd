import Navbar from "@/components/layout/Navbar";
import Sidebar from "@/components/sidebar/Sidebar";
import ProtectedRoute from "@/components/common/ProtectedRoute";
import RouteAccessGuard from "@/components/common/RouteAccessGuard";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ProtectedRoute>
      <div className="flex h-screen overflow-hidden">
        <Sidebar />

        {/* min-w-0 matters: a flex item defaults to min-width:auto, so wide
            content (the Opportunity board, a long table) widened the whole
            shell instead of scrolling inside its own container. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <Navbar />

          {/* relative keeps absolutely placed content (screen-reader labels
              among it) inside this scroll area. Without it such an element
              far down a long page stretched the document and put a second
              scrollbar, with a blank strip, under the whole app. */}
          <main className="relative flex-grow overflow-y-auto p-5 bg-[#f3f3f3] dark:bg-[#020b12] text-slate-900 dark:text-slate-100 transition-colors duration-300">
            <RouteAccessGuard>{children}</RouteAccessGuard>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
