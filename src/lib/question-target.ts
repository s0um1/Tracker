import { getGroupRole, isObjectId } from "@/lib/access";
import { canManageGroup } from "@/lib/group-roles";
import { jsonError } from "@/lib/utils";
import Subject from "@/models/Subject";
import type { ContentScope } from "@/types";

/** The error response when this person may not add a question there, otherwise null. */
export async function rejectQuestionTarget(
  userId: string,
  { groupId, subjectId, scope }: { groupId: unknown; subjectId: unknown; scope: unknown }
) {
  if (!isObjectId(groupId) || !isObjectId(subjectId)) return jsonError("groupId and subjectId are required");
  if (scope !== "group" && scope !== "personal") return jsonError("scope must be group or personal");

  const role = await getGroupRole(groupId, userId);
  if (!role) return jsonError("Not a member of this group", 403);
  if (scope === "group" && !canManageGroup(role)) {
    return jsonError("Only admins and co-admins can add group questions", 403);
  }

  const subject = await Subject.findById(subjectId).lean();
  if (!subject || !subject.isActive) return jsonError("Subject not found", 404);
  if (subject.scope !== (scope as ContentScope)) {
    return jsonError(`${scope === "group" ? "Group" : "Personal"} questions must use a ${scope} subject`);
  }
  if (scope === "group" && String(subject.groupId) !== groupId) {
    return jsonError("Subject does not belong to this group", 403);
  }
  if (scope === "personal" && String(subject.userId) !== userId) {
    return jsonError("Subject does not belong to you", 403);
  }
  return null;
}
