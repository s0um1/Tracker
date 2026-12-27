import { withAuth } from "@/lib/api-handler";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuthUserId, unauthorized } from "@/lib/api-auth";
import { jsonOk, jsonError } from "@/lib/utils";
import {
  serializeDoc,
  isGroupMember,
  canManageGroup,
  deleteSubjectData,
  invalidateGroupInsights,
} from "@/lib/services";
import { invalidateCachePrefix } from "@/lib/ttl-cache";
import Subject from "@/models/Subject";
import Group from "@/models/Group";

async function updateSubject(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const { id } = await params;
    const body = await request.json();
    const { totalQuestions, name, description, contentUnit, useForMockInterview, isActive } = body;

    const subject = await Subject.findById(id);
    if (!subject) return jsonError("Subject not found", 404);

    if (subject.scope === "group") {
      if (!subject.groupId) return jsonError("Invalid group subject", 400);
      const group = await Group.findById(subject.groupId).lean();
      if (!group || !canManageGroup(isGroupMember(group, userId))) {
        return jsonError("Only admins and co-admins can edit group tracks", 403);
      }
    } else if (String(subject.userId) !== userId) {
      return jsonError("Forbidden", 403);
    }

    const updates: Record<string, unknown> = {};
    if (totalQuestions !== undefined) {
      const n = Number(totalQuestions);
      if (!Number.isFinite(n) || n < 0) return jsonError("totalQuestions must be a non-negative number");
      updates.totalQuestions = Math.round(n);
    }
    if (typeof name === "string" && name.trim()) updates.name = name.trim();
    if (description !== undefined) updates.description = description?.trim() || undefined;
    if (contentUnit !== undefined) {
      const validUnits = ["questions", "videos", "chapters", "problems"];
      if (!validUnits.includes(contentUnit)) {
        return jsonError("contentUnit must be questions, videos, chapters, or problems");
      }
      updates.contentUnit = contentUnit;
    }
    if (useForMockInterview !== undefined) {
      if (subject.scope !== "group") {
        return jsonError("useForMockInterview only applies to group tracks");
      }
      updates.useForMockInterview = Boolean(useForMockInterview);
    }
    if (isActive !== undefined) {
      updates.isActive = Boolean(isActive);
    }

    if (Object.keys(updates).length === 0) return jsonError("No valid fields to update");

    const updated = await Subject.findByIdAndUpdate(id, updates, { returnDocument: "after" }).lean();
    if (subject.groupId) invalidateGroupInsights(String(subject.groupId));
    invalidateCachePrefix("analytics:");
    return jsonOk(serializeDoc(updated!));
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Failed to update subject", 500);
  }
}

async function deleteSubject(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const { id } = await params;

    const subject = await Subject.findById(id);
    if (!subject) return jsonError("Subject not found", 404);

    if (subject.scope === "group") {
      if (!subject.groupId) return jsonError("Invalid group subject", 400);
      const group = await Group.findById(subject.groupId).lean();
      const role = group ? isGroupMember(group, userId) : null;
      if (!role || !canManageGroup(role)) {
        return jsonError("Only group admins can delete group tracks", 403);
      }
    } else if (String(subject.userId) !== userId) {
      return jsonError("Forbidden", 403);
    }

    const groupId = subject.groupId ? String(subject.groupId) : null;
    await deleteSubjectData(id);
    if (groupId) invalidateGroupInsights(groupId);
    invalidateCachePrefix("analytics:");

    return jsonOk({ deleted: true });
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Failed to delete subject", 500);
  }
}
export const PATCH = withAuth(updateSubject);
export const DELETE = withAuth(deleteSubject);
