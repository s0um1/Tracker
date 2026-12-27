import { connectToDatabase } from "@/lib/mongodb";
import { requireAuthUserId, unauthorized, staleSession } from "@/lib/api-auth";
import { jsonOk, jsonError } from "@/lib/utils";
import { addGroupMember, serializeDoc, seedGroupSubjects } from "@/lib/services";
import { normalizeUser } from "@/lib/user";
import { generateJoinCode } from "@/lib/auth";
import {
  joinCodeExpiryDate,
  isJoinCodeActive,
  isValidJoinCode,
  MAX_GROUP_MEMBERS,
  normalizeJoinCode,
} from "@/lib/utils";
import { checkKeyedRateLimit } from "@/lib/auth-rate-limit";
import User from "@/models/User";
import Group from "@/models/Group";
import Subject from "@/models/Subject";

export async function POST(request: Request) {
  try {
    const userId = requireAuthUserId(request);
    await connectToDatabase();
    const body = await request.json();
    const {
      name, subjects, dailyStudyMinutes,
      preparationLevel, groupAction, groupName, joinCode,
      targetCompany, targetRole, interviewDate,
    } = body;

    const user = await User.findById(userId);
    if (!user) return staleSession();
    if (user.onboardingComplete) return jsonError("Onboarding already complete");

    if (name?.trim()) user.name = name.trim();
    user.preparationLevel = preparationLevel ?? user.preparationLevel;
    user.dailyStudyMinutes = dailyStudyMinutes ?? user.dailyStudyMinutes;
    if (typeof targetCompany === "string" && targetCompany.trim()) user.targetCompany = targetCompany.trim().slice(0, 120);
    if (typeof targetRole === "string" && targetRole.trim()) user.targetRole = targetRole.trim().slice(0, 120);
    const parsedInterviewDate = interviewDate ? new Date(interviewDate) : null;
    const validInterviewDate =
      parsedInterviewDate && !Number.isNaN(parsedInterviewDate.getTime()) ? parsedInterviewDate : undefined;

    let group;

    if (groupAction === "join" && joinCode) {
      // Same budget as the join screen, so onboarding can't be used to guess codes.
      if (!checkKeyedRateLimit(`join:${userId}`, 10)) {
        return jsonError("Too many join attempts. Try again in a few minutes.", 429);
      }
      const normalized = normalizeJoinCode(joinCode);
      if (!isValidJoinCode(normalized)) return jsonError("Join code must be 6 digits");
      group = await Group.findOne({ joinCode: normalized });
      if (!group) return jsonError("Invalid join code", 404);
      if (!isJoinCodeActive(group.joinCode, group.joinCodeExpiresAt)) {
        return jsonError("Join code has expired. Ask the group owner for a new code.", 400);
      }
      const alreadyMember = group.members.some((m) => String(m.userId) === userId);
      if (!alreadyMember) {
        const joined = await addGroupMember(group._id, userId);
        if (!joined) return jsonError(`This group is full (max ${MAX_GROUP_MEMBERS} members)`, 400);
        group = joined;
      }
    } else {
      let code = generateJoinCode();
      while (await Group.findOne({ joinCode: code })) {
        code = generateJoinCode();
      }

      group = await Group.create({
        name: groupName?.trim() || `${user.name}'s Prep Group`,
        joinCode: code,
        joinCodeExpiresAt: joinCodeExpiryDate(),
        ownerId: user._id,
        members: [{ userId: user._id, role: "owner", joinedAt: new Date() }],
        ...(validInterviewDate ? { interviewDate: validInterviewDate } : {}),
      });

      if (subjects?.length) {
        await seedGroupSubjects(String(group._id), subjects);
      }
    }

    if (groupAction === "join" && joinCode && Array.isArray(subjects) && subjects.length) {
      // Joining keeps the typed subjects as personal tracks (the group already has its own).
      const seen = new Set<string>();
      const names = subjects
        .filter((s: unknown): s is string => typeof s === "string")
        .map((s: string) => s.trim().slice(0, 80))
        .filter((s: string) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
      for (let i = 0; i < names.length; i++) {
        await Subject.create({
          userId: user._id,
          scope: "personal",
          name: names[i],
          priority: i < 2 ? "high" : "medium",
          order: i,
        });
      }
    }

    user.activeGroupId = group._id;
    user.onboardingComplete = true;
    await user.save();

    return jsonOk({
      user: normalizeUser(user),
      group: serializeDoc(group),
    }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") return unauthorized();
    return jsonError(err instanceof Error ? err.message : "Onboarding failed", 500);
  }
}
