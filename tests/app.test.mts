import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import nodemailer from "nodemailer";

import { connectToDatabase } from "@/lib/mongodb";
import { toDateInputValue, toDateTimeLocalValue } from "@/lib/utils";
import { renderEmail } from "@/lib/email-template";
import { isQuestionSolved } from "@/lib/question-gamification";
import { addGroupMember, deleteGroupData } from "@/lib/services";
import * as subjects from "@/app/api/subjects/route";
import * as subject from "@/app/api/subjects/[id]/route";
import * as questions from "@/app/api/practice-questions/route";
import * as question from "@/app/api/practice-questions/[id]/route";
import * as onboarding from "@/app/api/onboarding/route";
import * as dashboard from "@/app/api/dashboard/route";
import * as mockSession from "@/app/api/mock-interviews/session/route";
import * as account from "@/app/api/users/[id]/route";
import * as unsubscribe from "@/app/api/reminders/unsubscribe/route";
import * as markDone from "@/app/api/reminders/done/route";
import * as reminders from "@/app/api/cron/reminders/route";
import MockInterviewRound from "@/models/MockInterviewRound";
import User from "@/models/User";
import Group from "@/models/Group";
import Subject from "@/models/Subject";
import PracticeQuestion from "@/models/PracticeQuestion";
import QuestionProgress from "@/models/QuestionProgress";
import MockInterview from "@/models/MockInterview";
import MockInterviewSession from "@/models/MockInterviewSession";

type Handler = (request: Request, ctx: never) => Promise<Response>;

async function call(handler: unknown, userId: string, opts: { method?: string; body?: unknown; query?: string; id?: string; key?: string } = {}) {
  const request = new Request(`http://localhost/api${opts.query ?? ""}`, {
    method: opts.method ?? "GET",
    headers: { "x-user-id": userId, ...(opts.key ? { "idempotency-key": opts.key } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const response = await (handler as Handler)(request, { params: Promise.resolve({ id: opts.id }) } as never);
  return { status: response.status, data: (await response.json()).data };
}

let admin: string, member: string, outsider: string, groupId: string, trackId: string;
const newUser = async (name: string) => String((await User.create({ name, username: name, onboardingComplete: true }))._id);

before(async () => {
  await connectToDatabase();
  assert.match(mongoose.connection.host, /127\.0\.0\.1/, "tests must only run against the local database");
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  [admin, member, outsider] = await Promise.all(["admin", "member", "outsider"].map(newUser));
  const group = await Group.create({
    name: "Team",
    joinCode: "123456",
    joinCodeExpiresAt: new Date(Date.now() + 600_000),
    ownerId: admin,
    members: [
      { userId: admin, role: "owner" },
      { userId: member, role: "member" },
    ],
  });
  groupId = String(group._id);
  trackId = String((await Subject.create({ groupId, scope: "group", name: "DSA" }))._id);
});
after(() => mongoose.disconnect());

const addQuestion = (userId: string, extra: object, key?: string) =>
  call(questions.POST, userId, { method: "POST", key, body: { groupId, subjectId: trackId, content: "Two Sum", ...extra } });

test("a question counts only while done or revised", () => {
  assert.deepEqual(["done", "revised", "in_progress", "not_started"].map((status) => isQuestionSolved({ status })), [true, true, false, false]);
});

test("outsiders cannot read or add a group's tracks, members cannot add or edit them", async () => {
  assert.equal((await call(subjects.GET, outsider, { query: `?groupId=${groupId}` })).status, 403);
  for (const user of [outsider, member]) {
    assert.equal((await call(subjects.POST, user, { method: "POST", body: { groupId, name: "X" } })).status, 403);
  }
  assert.equal((await call(subject.PATCH, member, { method: "PATCH", id: trackId, body: { isActive: false } })).status, 403);
  assert.equal((await call(subject.PATCH, admin, { method: "PATCH", id: trackId, body: { name: "DSA" } })).status, 200);
});

test("a replayed offline create makes one question", async () => {
  const first = await addQuestion(admin, {}, "same-key");
  const again = await addQuestion(admin, {}, "same-key");
  assert.equal(first.status, 201);
  assert.equal(again.data._id, first.data._id);
  assert.equal(await PracticeQuestion.countDocuments({ groupId }), 1);
});

test("personal questions and notes belong to their owner", async () => {
  const own = await Subject.create({ userId: member, scope: "personal", name: "Mine" });
  const created = await addQuestion(member, { scope: "personal", subjectId: String(own._id) });
  const id = created.data._id;
  assert.equal((await call(question.PATCH, admin, { method: "PATCH", id, body: { notes: "hijack" } })).status, 403);
  assert.equal((await call(question.PATCH, member, { method: "PATCH", id, body: { notes: "keep" } })).data.notes, "keep");
  assert.equal((await call(question.PATCH, member, { method: "PATCH", id, body: { notes: "" } })).data.notes, "");
  assert.equal((await call(question.PATCH, member, { method: "PATCH", id, body: { notes: 5 } })).status, 400);
});

test("solved today drops when a question is un-marked", async () => {
  const q = await PracticeQuestion.findOne({ groupId, scope: "group" });
  const mark = (status: string) => call(question.PATCH, member, { method: "PATCH", id: String(q!._id), body: { status } });
  const solvedToday = async () => (await call(dashboard.GET, member)).data.daily.solvedToday;
  await mark("done");
  assert.equal(await solvedToday(), 1);
  await mark("in_progress");
  assert.equal(await solvedToday(), 0);
  await mark("done");
  assert.equal(await solvedToday(), 1);
});

test("questions without a date are listed last, whichever way dates are sorted", async () => {
  await addQuestion(admin, { content: "Old", practiceDate: "2026-01-05" });
  await addQuestion(admin, { content: "New", practiceDate: "2026-03-05" });
  await addQuestion(admin, { content: "Undated" });
  const titles = async (query: string) =>
    (await call(questions.GET, admin, { query: `?groupId=${groupId}&scope=group&period=all&sortBy=date&${query}` })).data.items
      .map((q: { content: string }) => q.content)
      .filter((t: string) => ["Old", "New", "Undated"].includes(t));
  for (const extra of ["page=1&limit=50", "page=1&limit=50&status=not_started"]) {
    assert.deepEqual(await titles(`sortDir=desc&${extra}`), ["New", "Old", "Undated"]);
    assert.deepEqual(await titles(`sortDir=asc&${extra}`), ["Old", "New", "Undated"]);
  }
});

test("mock feedback is visible only to the interviewee and its author", async () => {
  const third = await newUser("third");
  await addGroupMember(new mongoose.Types.ObjectId(groupId), third);
  const roundId = new mongoose.Types.ObjectId();
  const session = await MockInterviewSession.create({ groupId, roundId, intervieweeId: member, generatedBy: admin, questions: [] });
  await MockInterview.create({ userId: member, groupId, sessionId: session._id, interviewerId: admin, date: new Date(), score: 50, feedback: "private" });
  const query = `?groupId=${groupId}&intervieweeId=${member}&roundId=${roundId}`;
  const seenBy = async (user: string) => (await call(mockSession.GET, user, { query })).data.session.scores[0].feedback;
  assert.equal(await seenBy(member), "private");
  assert.equal(await seenBy(admin), "private");
  assert.equal(await seenBy(third), undefined);
});

test("simultaneous joins cannot pass the member limit", async () => {
  const ids = await Promise.all([1, 2, 3, 4, 5].map((n) => newUser(`joiner${n}`)));
  await Promise.all(ids.map((id) => addGroupMember(new mongoose.Types.ObjectId(groupId), id)));
  assert.equal((await Group.findById(groupId))!.members.length, 5);
});

test("onboarding limits invite code guesses", async () => {
  const guesser = String((await User.create({ name: "g", username: "guesser" }))._id);
  let last = 0;
  for (let i = 0; i < 11; i++) {
    last = (await call(onboarding.POST, guesser, { method: "POST", body: { groupAction: "join", joinCode: "000000" } })).status;
  }
  assert.equal(last, 429);
});

test("email cannot be cleared", async () => {
  const patch = (email: string) => call(account.PATCH, member, { method: "PATCH", id: member, body: { email } });
  assert.equal((await patch("")).status, 400);
  assert.equal((await patch("member@example.com")).status, 200);
});

test("reminder email: secret required, sent once, retried after a failure, unsubscribe is signed", async () => {
  Object.assign(process.env, { GMAIL_USER: "app@example.com", GMAIL_APP_PASSWORD: "abcd efgh", APP_URL: "https://app.test", CRON_SECRET: "s" });
  await User.updateOne({ _id: admin }, { email: "admin@example.com" }); // on without choosing
  await User.updateOne({ _id: member }, { emailReminders: false, mockReminders: false }); // switched off: never mailed
  let ok = false;
  const send = mock.fn(async (message: { subject: string; text: string; html: string; headers: Record<string, string> }) => {
    if (!ok) throw new Error("smtp down");
    return message;
  });
  mock.method(nodemailer, "createTransport", () => ({ sendMail: send }));
  const run = async (secret = "s") => {
    const request = new Request("http://localhost/api/cron/reminders", { headers: { authorization: `Bearer ${secret}` } });
    const response = await reminders.GET(request);
    return response.status === 200 ? (await response.json()).data : response.status;
  };
  const [h, m] = toDateTimeLocalValue(new Date()).slice(11).split(":").map(Number);
  const slot = Math.floor((h * 60 + m) / 15) * 15;
  const pickTime = (reminderMinutes: number) => User.updateOne({ _id: admin }, { reminderMinutes, $unset: { lastReminderOn: 1 } });
  assert.equal(await run("wrong"), 401);
  // Nothing assigned for today and no mock coming up: no email.
  await PracticeQuestion.deleteMany({ practiceDate: { $exists: true } });
  await pickTime(slot);
  assert.deepEqual(await run(), { sent: 0, failed: 0 });

  await addQuestion(admin, { content: "Due today", practiceDate: toDateInputValue(new Date()) });
  await pickTime(slot + 30);
  assert.deepEqual(await run(), { sent: 0, failed: 0 }); // their time hasn't come yet
  await pickTime(slot);
  assert.deepEqual(await run(), { sent: 0, failed: 1 });
  ok = true;
  assert.deepEqual(await run(), { sent: 1, failed: 0 });
  assert.deepEqual(await run(), { sent: 0, failed: 0 });

  // Mock interviews follow their own time: announced only when close, once per scheduled time.
  const schedule = (hoursAhead: number) =>
    MockInterviewRound.updateOne(
      { groupId, roundNumber: 1 },
      { startsAt: new Date(), endsAt: new Date(), interviewDate: new Date(Date.now() + hoursAhead * 3_600_000) },
      { upsert: true }
    );
  await schedule(5);
  assert.deepEqual(await run(), { sent: 0, failed: 0 });
  await schedule(2);
  ok = false;
  assert.deepEqual(await run(), { sent: 0, failed: 1 });
  ok = true;
  assert.deepEqual(await run(), { sent: 1, failed: 0 });
  assert.deepEqual(await run(), { sent: 0, failed: 0 });
  assert.match(send.mock.calls.at(-1)!.arguments[0].subject, /mock interview at/);
  const mail = send.mock.calls[1].arguments[0];
  const done = mail.text.match(/Mark done: (\S+)/)![1];
  const statusNow = async () => {
    const q = await PracticeQuestion.findOne({ content: "Due today" });
    return (await QuestionProgress.findOne({ userId: admin, questionId: q!._id }))?.status;
  };
  assert.equal((await markDone.POST(new Request(done.replace(/sig=.*/, "sig=bad"), { method: "POST" }))).status, 400);
  await markDone.GET(new Request(done));
  assert.notEqual(await statusNow(), "done"); // opening the link changes nothing
  assert.equal((await markDone.POST(new Request(done, { method: "POST" }))).status, 200);
  assert.equal(await statusNow(), "done");
  mock.restoreAll();
  const link = mail.headers["List-Unsubscribe"].slice(1, -1);
  const on = async () => (await User.findById(admin))!.emailReminders;
  assert.equal((await unsubscribe.POST(new Request(link.replace(/sig=.*/, "sig=bad")))).status, 400);
  await unsubscribe.GET(new Request(link));
  assert.notEqual(await on(), false);
  await unsubscribe.POST(new Request(link, { method: "POST" }));
  assert.equal(await on(), false);
  assert.match(mail.subject, /1 question due today/);
  assert.match(mail.text, /- Due today/);
  // Question titles and links are user input: nothing may break out of the markup or run.
  const { html } = renderEmail(
    { heading: "h", intro: "i", items: [{ title: "<img src=x>", link: "javascript:alert(1)" }], button: { label: "Open", path: "/" } },
    "https://app.test",
    "https://app.test/u"
  );
  assert.ok(html.includes("&lt;img src=x&gt;") && !html.includes("<img") && !html.includes("javascript:"));
});

test("deleting an account keeps the scores it gave; deleting a group keeps personal questions", async () => {
  const reviewer = await newUser("reviewer");
  await MockInterview.create({ userId: member, groupId, sessionId: new mongoose.Types.ObjectId(), interviewerId: reviewer, interviewer: "reviewer", date: new Date(), score: 70 });
  assert.equal((await call(account.DELETE, reviewer, { method: "DELETE", id: reviewer, body: { username: "reviewer" } })).status, 200);
  assert.equal((await MockInterview.findOne({ interviewerId: reviewer }))!.interviewer, "Former member");

  const personal = await PracticeQuestion.findOne({ userId: member, scope: "personal" });
  await deleteGroupData(groupId);
  assert.equal(await PracticeQuestion.countDocuments({ groupId, scope: "group" }), 0);
  assert.ok(await PracticeQuestion.exists({ _id: personal!._id }));
  assert.ok(await QuestionProgress.exists({ questionId: personal!._id }));
  assert.ok(await Subject.exists({ userId: member, scope: "personal" }));
});
