import { withAuth } from "@/lib/api-handler";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuthUserId, unauthorized } from "@/lib/api-auth";
import {
  jsonOk,
  jsonError,
  parseDateInput,
  normalizeQuestionStatus,
  isQuestionStatusPracticed,
  resolveQuestionBody,
} from "@/lib/utils";
import { applyFirstDonePoints } from "@/lib/question-gamification";
import { questionProgressFields } from "@/lib/question-progress";
import {
  serializeDoc,
  canManageGroup,
  invalidateGroupInsights,
  updateStudyStreak,
} from "@/lib/services";
import PracticeQuestion from "@/models/PracticeQuestion";
import QuestionProgress from "@/models/QuestionProgress";
import Subject from "@/models/Subject";
import { getGroupRole } from "@/lib/access";

async function updateQuestion(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const { id } = await params;
    const body = await request.json();

    const question = await PracticeQuestion.findById(id).lean();
    if (!question) return jsonError("Question not found", 404);

    const isOwner = String(question.userId) === userId;
    const role = await getGroupRole(String(question.groupId), userId);
    // A personal question is its owner's alone, in or out of the group it was created under.
    if (question.scope === "group" ? !role : !isOwner) return jsonError("Not authorized", 403);
    const canEditContent = isOwner || canManageGroup(role);
    const nextStatus = body.status ? normalizeQuestionStatus(body.status) : undefined;
    let pointsEarnedNow: number | undefined;

    if (body.notes !== undefined && (typeof body.notes !== "string" || body.notes.length > 2000)) {
      return jsonError("Notes must be text under 2000 characters");
    }

    const hasProgressUpdate =
      nextStatus !== undefined || body.confidence || body.notes !== undefined;

    if (hasProgressUpdate) {
      const existing = await QuestionProgress.findOne({ userId, questionId: id }).lean();
      const prevStatus = normalizeQuestionStatus(
        existing?.status ?? question.status ?? "not_started"
      );
      const progressUpdates: Record<string, unknown> = {};
      if (nextStatus) {
        progressUpdates.status = nextStatus;
        if (isQuestionStatusPracticed(nextStatus)) progressUpdates.lastPracticed = new Date();
        if (nextStatus === "done" || nextStatus === "revised") {
          const award = applyFirstDonePoints(
            prevStatus,
            nextStatus,
            question.practiceDate ?? new Date(),
            existing ?? undefined
          );
          if (award.pointsAwarded != null) progressUpdates.pointsAwarded = award.pointsAwarded;
          if (award.firstCompletedAt) progressUpdates.firstCompletedAt = award.firstCompletedAt;
          pointsEarnedNow = award.pointsEarnedNow;
        }
      }
      if (body.confidence) progressUpdates.confidence = body.confidence;
      // "" (not undefined) so clearing a note sticks instead of falling back to an older copy.
      if (body.notes !== undefined) progressUpdates.notes = body.notes.trim();
      // A first progress row created by a note must not reset the status stored on an older question.
      if (!existing) progressUpdates.status ??= prevStatus;

      const progress = await QuestionProgress.findOneAndUpdate(
        { userId, questionId: id },
        progressUpdates,
        { returnDocument: "after", upsert: true }
      ).lean();

      if (progress) {
        if (question.scope === "personal") {
          await PracticeQuestion.findByIdAndUpdate(id, {
            status: progress.status,
            confidence: progress.confidence,
            lastPracticed: progress.lastPracticed,
            notes: progress.notes,
            ...(progress.pointsAwarded != null ? { pointsAwarded: progress.pointsAwarded } : {}),
            ...(progress.firstCompletedAt
              ? { firstCompletedAt: progress.firstCompletedAt }
              : {}),
          });
        }
      }

      // Practising or solving a question counts as a study day.
      if (nextStatus && isQuestionStatusPracticed(nextStatus)) await updateStudyStreak(userId);

      invalidateGroupInsights(String(question.groupId));

      const progressView = questionProgressFields(progress, question);

      if (!canEditContent) {
        return jsonOk({
          ...serializeDoc(question),
          ...progressView,
          pointsEarnedNow,
        });
      }
    }

    if (!canEditContent) return jsonError("Not authorized to edit this question", 403);

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined || body.content !== undefined || body.description !== undefined) {
      const resolved = resolveQuestionBody({
        content: body.content,
        title: body.title,
        description: body.description,
      });
      if ("error" in resolved) return jsonError(resolved.error);
      updates.content = resolved.content;
    }
    if (body.link !== undefined) updates.link = body.link?.trim() || undefined;
    if (body.difficulty) updates.difficulty = body.difficulty;
    if (body.subjectId) {
      const subject = await Subject.findById(body.subjectId).lean();
      if (!subject) return jsonError("Subject not found", 404);
      if (
        question.scope === "group" &&
        (subject.scope !== "group" || String(subject.groupId) !== String(question.groupId))
      ) {
        return jsonError("Group questions must use a group subject");
      }
      if (question.scope === "personal") {
        if (subject.scope !== "personal") {
          return jsonError("Personal questions must use a personal subject");
        }
        if (String(subject.userId) !== userId) {
          return jsonError("Subject does not belong to you", 403);
        }
      }
      updates.subjectId = body.subjectId;
    }
    if (body.topicId !== undefined) updates.topicId = body.topicId || undefined;
    if (body.practiceDate === null || body.practiceDate === "") {
      updates.$unset = { practiceDate: 1 };
    } else if (body.practiceDate) {
      updates.practiceDate = parseDateInput(body.practiceDate);
    }

    const updated = await PracticeQuestion.findByIdAndUpdate(id, updates, { returnDocument: "after" }).lean();
    if (!updated) return jsonError("Question not found", 404);

    const progress = await QuestionProgress.findOne({ userId, questionId: id }).lean();
    const progressView = questionProgressFields(progress, updated);

    return jsonOk({
      ...serializeDoc(updated),
      ...progressView,
      pointsEarnedNow,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Failed to update question", 500);
  }
}

async function deleteQuestion(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const { id } = await params;

    const question = await PracticeQuestion.findById(id).lean();
    if (!question) return jsonError("Question not found", 404);

    const isOwner = String(question.userId) === userId;
    const role = await getGroupRole(String(question.groupId), userId);
    const canDelete =
      question.scope === "group" ? role !== null && (isOwner || canManageGroup(role)) : isOwner;
    if (!canDelete) return jsonError("Not authorized to delete this question", 403);

    await QuestionProgress.deleteMany({ questionId: id });
    await PracticeQuestion.deleteMany({ sourceGroupQuestionId: id, scope: "personal" });
    await PracticeQuestion.findByIdAndDelete(id);
    return jsonOk({ deleted: true });
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Failed to delete question", 500);
  }
}
export const PATCH = withAuth(updateQuestion);
export const DELETE = withAuth(deleteQuestion);
