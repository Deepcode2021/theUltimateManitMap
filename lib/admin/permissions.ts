import type { AdminProfile, AdminRole, SystemSettingsState } from "./types";

export type AdminPermission =
  | "view_admin"
  | "edit_draft"
  | "submit_review"
  | "review_change"
  | "publish_direct"
  | "publish_approved"
  | "archive_restore"
  | "edit_geometry"
  | "upload_assets"
  | "import_data"
  | "export_data"
  | "view_discovery"
  | "stage_discovery"
  | "approve_discovery"
  | "restore_version"
  | "view_audit"
  | "manage_users"
  | "manage_settings";

const ROLE_PERMISSIONS: Record<AdminRole, Set<AdminPermission>> = {
  OWNER: new Set<AdminPermission>([
    "view_admin",
    "edit_draft",
    "submit_review",
    "review_change",
    "publish_direct",
    "publish_approved",
    "archive_restore",
    "edit_geometry",
    "upload_assets",
    "import_data",
    "export_data",
    "view_discovery",
    "stage_discovery",
    "approve_discovery",
    "restore_version",
    "view_audit",
    "manage_users",
    "manage_settings",
  ]),
  ADMIN: new Set<AdminPermission>([
    "view_admin",
    "edit_draft",
    "submit_review",
    "review_change",
    "publish_direct",
    "publish_approved",
    "archive_restore",
    "edit_geometry",
    "upload_assets",
    "import_data",
    "export_data",
    "view_discovery",
    "stage_discovery",
    "restore_version",
    "view_audit",
  ]),
  EDITOR: new Set<AdminPermission>([
    "view_admin",
    "edit_draft",
    "submit_review",
    "edit_geometry",
    "upload_assets",
    "import_data",
    "export_data",
    "view_discovery",
    "stage_discovery",
    "view_audit",
  ]),
  REVIEWER: new Set<AdminPermission>([
    "view_admin",
    "review_change",
    "export_data",
    "view_discovery",
    "view_audit",
  ]),
};

export function hasAdminPermission(
  profile: AdminProfile | null | undefined,
  permission: AdminPermission,
  settings?: SystemSettingsState
): boolean {
  if (!profile || !profile.is_active) return false;

  if (permission === "publish_approved") {
    if (profile.role === "OWNER") return true;
    if (profile.role === "ADMIN") {
      return settings ? settings.allow_admin_direct_publish : true;
    }
    if (profile.role === "REVIEWER") {
      const settingsAllow = settings ? settings.allow_reviewer_publish : true;
      return Boolean(profile.can_publish_directly && settingsAllow);
    }
    return false;
  }

  if (permission === "publish_direct") {
    if (profile.role === "OWNER") return true;
    if (profile.role === "ADMIN") {
      return settings ? settings.allow_admin_direct_publish : true;
    }
    return false;
  }

  if (permission === "approve_discovery") {
    if (profile.role === "OWNER") return true;
    if (profile.role === "ADMIN") {
      return Boolean(settings?.allow_admin_discovery_approve);
    }
    if (profile.role === "REVIEWER") {
      return Boolean(settings?.allow_reviewer_discovery_approve);
    }
    return false;
  }

  return ROLE_PERMISSIONS[profile.role].has(permission);
}

export function assertPermission(
  profile: AdminProfile | null | undefined,
  permission: AdminPermission,
  settings?: SystemSettingsState
): void {
  if (!hasAdminPermission(profile, permission, settings)) {
    throw new Error(
      `Forbidden: role '${profile?.role ?? "ANONYMOUS"}' lacks '${permission}' permission.`
    );
  }
}
