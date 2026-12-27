import mongoose from "mongoose";
import { ensureMockInterviewIndexes, isDuplicateKeyError } from "@/lib/db-indexes";
import { isSameIstDay } from "@/lib/utils";
import MockInterviewRound from "@/models/MockInterviewRound";
import MockInterviewSlot from "@/models/MockInterviewSlot";
import Group from "@/models/Group";
import MockInterview from "@/models/MockInterview";
import MockInterviewSession from "@/models/MockInterviewSession";
import PracticeQuestion from "@/models/PracticeQuestion";
import QuestionProgress from "@/models/QuestionProgress";

export function mockObjectIds(groupId: string, roundId: string, intervieweeId: string) {
  return {
    groupId: new mongoose.Types.ObjectId(groupId),
    roundId: new mongoose.Types.ObjectId(roundId),
    intervieweeId: new mongoose.Types.ObjectId(intervieweeId),
  };
}

export async function upsertMockInterviewSlot(params: {
  groupId: string;
  roundId: string;
  intervieweeId: string;
  scheduledAt: Date;
  scheduledBy: string;
}) {
  await ensureMockInterviewIndexes();
  const ids = mockObjectIds(params.groupId, params.roundId, params.intervieweeId);
  return MockInterviewSlot.findOneAndUpdate(
    ids,
    {
      $set: {
        scheduledAt: params.scheduledAt,
        scheduledBy: new mongoose.Types.ObjectId(params.scheduledBy),
      },
      $setOnInsert: ids,
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );
}

export type MockRoundRecord = {
  _id: { toString(): string };
  roundNumber: number;
  interviewDate?: Date;
  completedAt?: Date;
  startsAt: Date;
  createdAt: Date;
};

export async function listMockRounds(groupId: string): Promise<MockRoundRecord[]> {
  let rounds = await MockInterviewRound.find({ groupId }).sort({ roundNumber: 1 }).lean();
  if (rounds.length === 0) {
    const now = new Date();
    try {
      const created = await MockInterviewRound.create({
        groupId,
        roundNumber: 1,
        startsAt: now,
        endsAt: now,
      });
      rounds = [created.toObject() as (typeof rounds)[number]];
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      rounds = await MockInterviewRound.find({ groupId }).sort({ roundNumber: 1 }).lean();
    }
  }
  return rounds as MockRoundRecord[];
}

export async function createNextMockRound(
  groupId: string,
  interviewDate: Date
): Promise<MockRoundRecord> {
  const rounds = await listMockRounds(groupId);
  const nextNumber = rounds.length + 1;
  try {
    const created = await MockInterviewRound.create({
      groupId,
      roundNumber: nextNumber,
      interviewDate,
      startsAt: interviewDate,
      endsAt: interviewDate,
    });
    return created.toObject() as MockRoundRecord;
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    const latest = await MockInterviewRound.findOne({ groupId })
      .sort({ roundNumber: -1 })
      .lean();
    if (!latest) throw err;
    return latest as MockRoundRecord;
  }
}

export function getCurrentRound(rounds: MockRoundRecord[]) {
  return rounds[rounds.length - 1] ?? null;
}

export function isOnMockInterviewDate(interviewDate?: Date | string | null): boolean {
  if (!interviewDate) return false;
  return isSameIstDay(interviewDate);
}

export function resolveRoundDate(
  round: Pick<MockRoundRecord, "interviewDate" | "startsAt">,
  slotDate?: Date | null
): Date | null {
  return round.interviewDate ?? slotDate ?? round.startsAt ?? null;
}

export async function roundInterviewDates(
  groupId: string,
  rounds: MockRoundRecord[]
): Promise<Map<string, Date | null>> {
  const roundIds = rounds.map((r) => String(r._id));
  const slots = await MockInterviewSlot.find({
    groupId,
    roundId: { $in: roundIds },
  }).lean();

  const slotByRound = new Map<string, Date>();
  for (const slot of slots) {
    const key = String(slot.roundId);
    const existing = slotByRound.get(key);
    if (!existing || slot.scheduledAt < existing) {
      slotByRound.set(key, slot.scheduledAt);
    }
  }

  const map = new Map<string, Date | null>();
  for (const round of rounds) {
    const id = String(round._id);
    map.set(id, resolveRoundDate(round, slotByRound.get(id)));
  }
  return map;
}

/** One query for all members — avoids re-loading group question ids per member. */
export async function countQuestionsDoneBatch(
  memberIds: string[],
  groupId: string,
  until?: Date
): Promise<Map<string, number>> {
  const zeros = new Map(memberIds.map((id) => [id, 0]));
  if (memberIds.length === 0) return zeros;

  const questionIds = await PracticeQuestion.find({ groupId, scope: "group" }).distinct("_id");
  if (questionIds.length === 0) return zeros;

  const match: Record<string, unknown> = {
    userId: { $in: memberIds.map((id) => new mongoose.Types.ObjectId(id)) },
    questionId: { $in: questionIds },
    status: { $in: ["done", "revised"] },
  };
  if (until) {
    match.lastPracticed = { $lte: until };
  }

  const rows = await QuestionProgress.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: match },
    { $group: { _id: "$userId", count: { $sum: 1 } } },
  ]);

  for (const row of rows) {
    zeros.set(String(row._id), row.count);
  }
  return zeros;
}

/**
 * Marks a round complete once every member has a mock session scored by all their peers.
 * Returns true when the round is (now) complete. Safe to call after every submitted score.
 */
export async function autoCompleteRoundIfDone(groupId: string, roundId: string): Promise<boolean> {
  const round = await MockInterviewRound.findById(roundId).lean();
  if (!round) return false;
  if (round.completedAt) return true;

  const group = await Group.findById(groupId).lean();
  if (!group || group.members.length < 2) return false;
  const memberIds = group.members.map((m) => String(m.userId));

  const sessions = await MockInterviewSession.find({ groupId, roundId }).lean();
  if (memberIds.some((id) => !sessions.some((s) => String(s.intervieweeId) === id))) return false;

  const scores = await MockInterview.find({ sessionId: { $in: sessions.map((s) => s._id) } })
    .select("sessionId")
    .lean();
  const scoreCount = new Map<string, number>();
  for (const sc of scores) scoreCount.set(String(sc.sessionId), (scoreCount.get(String(sc.sessionId)) ?? 0) + 1);
  const everyoneScored = sessions.every((s) => (scoreCount.get(String(s._id)) ?? 0) >= memberIds.length - 1);
  if (!everyoneScored) return false;

  await MockInterviewRound.findByIdAndUpdate(roundId, { completedAt: new Date() });
  return true;
}
