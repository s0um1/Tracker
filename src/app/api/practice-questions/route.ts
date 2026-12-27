import { withAuth } from "@/lib/api-handler";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuthUserId, unauthorized } from "@/lib/api-auth";
import {
  jsonOk,
  jsonError,
  parseDateInput,
  addIstDays,
  formatSubjectTrack,
  normalizeQuestionStatus,
  questionDatePeriodRange,
  practiceQuestionScheduledInPeriod,
  compareQuestions,
  DEFAULT_QUESTION_TABLE_SORT,
  type QuestionDatePeriod,
  type QuestionSortField,
  type QuestionSortDir,
  resolveQuestionBody,
  escapeRegex,
  questionMatchesSearch,
} from "@/lib/utils";
import {
  serializeDoc,
  seedQuestionProgressForMembers,
  invalidateGroupInsights,
} from "@/lib/services";
import mongoose from "mongoose";
import { questionProgressFields } from "@/lib/question-progress";
import { NATIVE_PERSONAL_QUESTION_FILTER } from "@/lib/practice-question-filters";
import { rejectQuestionTarget } from "@/lib/question-target";
import PracticeQuestion from "@/models/PracticeQuestion";
import QuestionProgress from "@/models/QuestionProgress";
import Subject from "@/models/Subject";
import Topic from "@/models/Topic";
import Group from "@/models/Group";
import type { ContentScope, ContentUnit } from "@/types";

function dayRange(dateStr: string) {
  const start = parseDateInput(dateStr);
  return { start, end: addIstDays(start, 1) };
}

export async function GET(request: Request) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const groupId = searchParams.get("groupId");
    const subjectIds = (searchParams.get("subjectId") ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter((v) => mongoose.isValidObjectId(v));
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const topicId = searchParams.get("topicId");
    const date = searchParams.get("date");
    const period = searchParams.get("period") as QuestionDatePeriod | null;
    const scope = searchParams.get("scope") as ContentScope | "all" | null;

    // groupId is optional: leave it out (or send "all") for every group the person is in, or pass one group.
    const myGroups = await Group.find({ "members.userId": userId }).select("_id name members").lean();
    let groupIds = myGroups.map((g) => String(g._id));
    if (groupId && groupId !== "all") {
      if (!mongoose.isValidObjectId(groupId) || !groupIds.includes(groupId)) {
        return jsonError("Not a member of this group", 403);
      }
      groupIds = [groupId];
    }
    const groupNames = new Map(myGroups.map((g) => [String(g._id), g.name]));

    const subjects = await Subject.find({
      $or: [
        { groupId: { $in: groupIds }, scope: "group", isActive: true },
        { userId, scope: "personal", isActive: true },
      ],
    })
      .select("_id name totalQuestions contentUnit")
      .lean();

    const filters: Record<string, unknown>[] = [];
    if (!scope || scope === "all" || scope === "group") {
      filters.push({ groupId: { $in: groupIds }, scope: "group" });
    }
    if (!scope || scope === "all" || scope === "personal") {
      // Personal questions belong to the person, whichever group they were created under.
      filters.push({ userId, scope: "personal", ...NATIVE_PERSONAL_QUESTION_FILTER });
    }

    const questionFilter: Record<string, unknown> =
      filters.length === 1 ? filters[0] : { $or: filters };
    if (subjectIds.length === 1) questionFilter.subjectId = subjectIds[0];
    else if (subjectIds.length > 1) questionFilter.subjectId = { $in: subjectIds };
    if (topicId) questionFilter.topicId = topicId;

    const customRange =
      dateFrom || dateTo
        ? {
            start: dateFrom ? parseDateInput(dateFrom) : new Date(0),
            // dateTo is inclusive, so the range ends at the start of the next day.
            end: dateTo ? addIstDays(parseDateInput(dateTo), 1) : new Date(8.64e15),
          }
        : null;
    const periodRange =
      customRange ??
      (period && period !== "all" ? questionDatePeriodRange(period) : date ? dayRange(date) : null);

    if (periodRange) {
      const { start, end } = periodRange;
      questionFilter.$and = [
        ...(Array.isArray(questionFilter.$and) ? questionFilter.$and : []),
        practiceQuestionScheduledInPeriod(start, end),
      ];
    }

    const pageParam = searchParams.get("page");
    const limitParam = searchParams.get("limit");
    const paginate = pageParam !== null || limitParam !== null;
    const page = Math.max(1, parseInt(pageParam ?? "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(limitParam ?? "20", 10) || 20));
    const skip = (page - 1) * limit;

    const sortByParam = searchParams.get("sortBy");
    const sortBy: QuestionSortField =
      sortByParam === "status" ||
      sortByParam === "track" ||
      sortByParam === "date" ||
      sortByParam === "scope"
        ? sortByParam
        : DEFAULT_QUESTION_TABLE_SORT.sortBy;
    const sortDirParam = searchParams.get("sortDir");
    const sortDir: QuestionSortDir =
      sortDirParam === "asc" || sortDirParam === "desc"
        ? sortDirParam
        : DEFAULT_QUESTION_TABLE_SORT.sortDir;
    const searchTerm = searchParams.get("search")?.trim() ?? "";
    const statusFilter = new Set(
      (searchParams.get("status") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map(normalizeQuestionStatus)
    );
    const difficultyFilter = (searchParams.get("difficulty") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s === "easy" || s === "medium" || s === "hard");
    if (difficultyFilter.length > 0) {
      questionFilter.difficulty = { $in: difficultyFilter };
    }

    const activeSubjectIds = subjects.map((s) => s._id);
    if (activeSubjectIds.length === 0) {
      if (paginate) {
        return jsonOk({ items: [], total: 0, page, limit });
      }
      return jsonOk([]);
    }
    questionFilter.$and = [
      ...(Array.isArray(questionFilter.$and) ? questionFilter.$and : []),
      { subjectId: { $in: activeSubjectIds } },
    ];

    if (searchTerm) {
      const regex = new RegExp(escapeRegex(searchTerm), "i");
      const matchingSubjectIds = subjects
        .filter((s) => regex.test(s.name))
        .map((s) => s._id);
      const searchOr: Record<string, unknown>[] = [{ content: regex }];
      if (matchingSubjectIds.length > 0) {
        searchOr.push({ subjectId: { $in: matchingSubjectIds } });
      }
      questionFilter.$and = [
        ...(Array.isArray(questionFilter.$and) ? questionFilter.$and : []),
        { $or: searchOr },
      ];
    }

    const mapQuestion = (
      q: {
      _id: unknown;
      scope: string;
      groupId?: unknown;
      subjectId: unknown;
      practiceDate?: Date;
      createdAt: Date;
      status?: string;
      confidence?: string;
      lastPracticed?: Date;
      notes?: string;
      },
      subjectMap: Map<string, { name: string; totalQuestions?: number; contentUnit?: ContentUnit }>,
      progressMap: Map<string, { status?: string; confidence?: string; lastPracticed?: Date; notes?: string }>
    ) => {
      const base = serializeDoc(q);
      const practiceDate = q.practiceDate?.toISOString();
      const subject = subjectMap.get(String(q.subjectId));
      const trackLabel = subject
        ? formatSubjectTrack({
            name: subject.name,
            totalQuestions: subject.totalQuestions ?? 0,
            contentUnit: subject.contentUnit ?? "questions",
          })
        : "";
      const p = progressMap.get(String(q._id));
      const fields = questionProgressFields(p, q);
      return {
        ...base,
        practiceDate,
        groupName: q.scope === "group" ? groupNames.get(String(q.groupId)) : undefined,
        subjectName: subject?.name ?? "",
        trackLabel,
        ...fields,
      };
    };

    async function progressForQuestions(questions: { _id: unknown }[]) {
      const ids = questions.map((q) => q._id as mongoose.Types.ObjectId);
      if (ids.length === 0) return new Map();
      const progressRows = await QuestionProgress.find({
        userId,
        questionId: { $in: ids },
      }).lean();
      return new Map(progressRows.map((p) => [String(p.questionId), p]));
    }

    // Sorting/progress needs every match, but the heavy `content` body is only
    // needed for search filtering and for the rows actually returned.
    const baseFields =
      "_id scope subjectId topicId practiceDate createdAt status confidence lastPracticed notes difficulty userId groupId";
    const questionFields = searchTerm ? `${baseFields} content link` : baseFields;

    const subjectMap = new Map(subjects.map((s) => [String(s._id), s]));

    // Fast path: newest-first needs no per-user progress, so let MongoDB sort and paginate instead of
    // loading every match into memory. Oldest-first can't: MongoDB would put undated questions first.
    if (paginate && !searchTerm && statusFilter.size === 0 && sortBy === "date" && sortDir === "desc") {
      const [total, pageDocs] = await Promise.all([
        PracticeQuestion.countDocuments(questionFilter),
        PracticeQuestion.find(questionFilter)
          .select(`${baseFields} content link`)
          .sort({ practiceDate: -1, createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
      ]);
      const progress = await progressForQuestions(pageDocs);
      const items = pageDocs.map((q) => ({
        ...mapQuestion(q, subjectMap, progress),
        content: q.content ?? "",
        link: q.link,
      }));
      return jsonOk({ items, total, page, limit });
    }

    const questions = await PracticeQuestion.find(questionFilter).select(questionFields).lean();

    // Status filtering/sorting depends on each user's progress, so that case needs every row mapped.
    const needsProgressForAll = statusFilter.size > 0 || sortBy === "status";

    let result: ReturnType<typeof mapQuestion>[];
    let total: number;

    if (needsProgressForAll) {
      const progressMap = await progressForQuestions(questions);
      result = questions
        .map((q) => mapQuestion(q, subjectMap, progressMap))
        .sort((a, b) => compareQuestions(a, b, sortBy, sortDir));
      if (statusFilter.size > 0) {
        result = result.filter((q) => statusFilter.has(normalizeQuestionStatus(q.status)));
      }
      if (searchTerm) {
        result = result.filter((q) =>
          questionMatchesSearch(
            {
              content: String((q as { content?: string }).content ?? ""),
              trackLabel: q.trackLabel,
              subjectName: q.subjectName,
            },
            searchTerm
          )
        );
      }
      total = result.length;
      if (paginate) result = result.slice(skip, skip + limit);
    } else {
      // Filter and sort on small records, then build full objects (and load progress) for one page only.
      const trackLabels = new Map<string, { label: string; name: string }>();
      for (const [id, subject] of subjectMap) {
        trackLabels.set(id, {
          name: subject.name,
          label: formatSubjectTrack({
            name: subject.name,
            totalQuestions: subject.totalQuestions ?? 0,
            contentUnit: subject.contentUnit ?? "questions",
          }),
        });
      }
      const rows = questions.map((q) => {
        const track = trackLabels.get(String(q.subjectId));
        return {
          q,
          key: {
            _id: String(q._id),
            practiceDate: q.practiceDate?.toISOString(),
            createdAt: new Date(q.createdAt).toISOString(),
            status: q.status ?? "not_started",
            scope: q.scope,
            trackLabel: track?.label ?? "",
            subjectName: track?.name ?? "",
          },
        };
      });
      const matched = searchTerm
        ? rows.filter(({ q, key }) =>
            questionMatchesSearch(
              {
                content: String((q as { content?: string }).content ?? ""),
                trackLabel: key.trackLabel,
                subjectName: key.subjectName,
              },
              searchTerm
            )
          )
        : rows;
      matched.sort((a, b) => compareQuestions(a.key, b.key, sortBy, sortDir));
      total = matched.length;
      const pageRows = paginate ? matched.slice(skip, skip + limit) : matched;
      const pageDocs = pageRows.map((r) => r.q);
      const progressMap = await progressForQuestions(pageDocs);
      result = pageDocs.map((q) => mapQuestion(q, subjectMap, progressMap));
    }

    if (!searchTerm && result.length > 0) {
      const bodies = await PracticeQuestion.find({ _id: { $in: result.map((q) => q._id) } })
        .select("_id content link")
        .lean();
      const bodyMap = new Map(bodies.map((b) => [String(b._id), b]));
      result = result.map((q) => {
        const b = bodyMap.get(String(q._id));
        return { ...q, content: b?.content ?? "", link: b?.link };
      });
    }

    if (paginate) {
      return jsonOk({ items: result, total, page, limit });
    }
    return jsonOk(result);
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Failed to fetch questions", 500);
  }
}

async function createQuestion(request: Request) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const body = await request.json();
    const {
      groupId,
      subjectId,
      topicId,
      content,
      link,
      difficulty,
      scope = "group",
      practiceDate,
    } = body;

    const resolved = resolveQuestionBody({ content, title: body.title, description: body.description });
    if ("error" in resolved) return jsonError(resolved.error);
    const questionContent = resolved.content;
    const rejected = await rejectQuestionTarget(userId, { groupId, subjectId, scope });
    if (rejected) return rejected;

    if (topicId) {
      const topic = await Topic.findById(topicId).lean();
      if (!topic || String(topic.subjectId) !== subjectId) {
        return jsonError("Topic does not belong to this subject");
      }
    }

    const parsedPracticeDate = practiceDate ? parseDateInput(practiceDate) : undefined;

    const question = await PracticeQuestion.create({
      userId,
      groupId,
      scope,
      subjectId,
      topicId: topicId || undefined,
      ...(parsedPracticeDate ? { practiceDate: parsedPracticeDate } : {}),
      content: questionContent,
      link: link?.trim(),
      difficulty: difficulty ?? "medium",
    });

    if (scope === "group") {
      await seedQuestionProgressForMembers(String(question._id), groupId);
    } else {
      await QuestionProgress.findOneAndUpdate(
        { userId, questionId: question._id },
        { status: "not_started", confidence: "weak" },
        { upsert: true }
      );
    }
    invalidateGroupInsights(groupId);

    return jsonOk(serializeDoc(question), 201);
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Failed to create question", 500);
  }
}
export const POST = withAuth(createQuestion);
