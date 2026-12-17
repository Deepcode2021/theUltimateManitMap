import { redirect } from "next/navigation";
import { getCurrentAdminSession } from "@/lib/admin/auth";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string; next?: string }>;
}) {
  const params = await searchParams;
  const auth = await getCurrentAdminSession();

  if (auth.configured && auth.session) {
    redirect("/admin");
  }

  return (
    <AdminLoginForm
      supabaseConfigured={auth.configured}
      reason={params.reason}
      nextPath={params.next}
    />
  );
}
