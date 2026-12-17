import { redirect } from "next/navigation";
import { getCurrentAdminSession } from "@/lib/admin/auth";
import { AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getCurrentAdminSession();

  if (!auth.configured) {
    redirect("/admin/login?reason=backend_unconfigured");
  }

  if (!auth.session) {
    redirect("/admin/login?reason=auth_required");
  }

  return <AdminShell profile={auth.session.profile}>{children}</AdminShell>;
}
