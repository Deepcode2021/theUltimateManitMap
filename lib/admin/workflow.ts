import type { AdminProfile, PublishStatus, SystemSettingsState } from "./types";
import { hasAdminPermission } from "./permissions";

export type WorkflowAction =
  | "SAVE_DRAFT"
  | "SUBMIT_REVIEW"
  | "APPROVE"
  | "REJECT"
  | "PUBLISH"
  | "ARCHIVE"
  | "RESTORE";

const ALLOWED_TRANSITIONS: Record<PublishStatus, WorkflowAction[]> = {
  DRAFT: ["SAVE_DRAFT", "SUBMIT_REVIEW", "PUBLISH", "ARCHIVE"],
  PENDING_REVIEW: ["APPROVE", "REJECT", "PUBLISH", "ARCHIVE"],
  APPROVED: ["PUBLISH", "SAVE_DRAFT", "ARCHIVE"],
  PUBLISHED: ["SAVE_DRAFT", "ARCHIVE"],
  REJECTED: ["SAVE_DRAFT", "SUBMIT_REVIEW", "ARCHIVE"],
  ARCHIVED: ["RESTORE"],
};

export function resolveNextPublishStatus(
  currentStatus: PublishStatus,
  action: WorkflowAction,
  actor: AdminProfile,
  settings?: SystemSettingsState
): PublishStatus {
  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(action)) {
    throw new Error(`Invalid workflow transition: cannot perform '${action}' from '${currentStatus}'.`);
  }

  switch (action) {
    case "SAVE_DRAFT":
      if (!hasAdminPermission(actor, "edit_draft", settings)) {
        throw new Error("Role is not permitted to save drafts.");
      }
      return "DRAFT";

    case "SUBMIT_REVIEW":
      if (!hasAdminPermission(actor, "submit_review", settings)) {
        throw new Error("Role is not permitted to submit changes for review.");
      }
      return "PENDING_REVIEW";

    case "APPROVE":
      if (!hasAdminPermission(actor, "review_change", settings)) {
        throw new Error("Role is not permitted to approve changes.");
      }
      return "APPROVED";

    case "REJECT":
      if (!hasAdminPermission(actor, "review_change", settings)) {
        throw new Error("Role is not permitted to reject changes.");
      }
      return "REJECTED";

    case "PUBLISH":
      if (currentStatus === "DRAFT" || currentStatus === "PENDING_REVIEW") {
        if (!hasAdminPermission(actor, "publish_direct", settings)) {
          throw new Error("Direct publishing requires OWNER or authorized ADMIN permission.");
        }
      } else if (!hasAdminPermission(actor, "publish_approved", settings)) {
        throw new Error("User is not authorized to publish approved changes.");
      }
      return "PUBLISHED";

    case "ARCHIVE":
      if (!hasAdminPermission(actor, "archive_restore", settings)) {
        throw new Error("Archiving records requires ADMIN or OWNER permission.");
      }
      return "ARCHIVED";

    case "RESTORE":
      if (!hasAdminPermission(actor, "archive_restore", settings)) {
        throw new Error("Restoring archived records requires ADMIN or OWNER permission.");
      }
      return "DRAFT";
  }
}
