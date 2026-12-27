import { googleCalendarUrl } from "@/lib/calendar";
import type { EmailContent } from "@/lib/email-template";
import { markDoneSignature } from "@/lib/session";
import { getTodayQuestionsForUser } from "@/lib/services";
import { formatDateTime } from "@/lib/utils";
import Group from "@/models/Group";
import MockInterviewRound from "@/models/MockInterviewRound";

/**
 * How far ahead a mock interview is announced. The job runs every 15 minutes, so the email goes out about
 * 3 hours before, which still leaves over an hour when the scheduler runs late.
 */
const MOCK_LEAD_MS = 3 * 60 * 60 * 1000;

const DONE_LINK_MS = 7 * 24 * 60 * 60 * 1000;

async function markDonePath(userId: string, questionId: string) {
  const expires = Date.now() + DONE_LINK_MS;
  const sig = await markDoneSignature(userId, questionId, expires);
  return `/api/reminders/done?user=${userId}&question=${questionId}&expires=${expires}&sig=${sig}`;
}

const groupsOf = (userId: string) => Group.find({ "members.userId": userId }).select("_id name").lean();

/** The questions assigned for today that are still unsolved, as an email, or null when there are none. */
export async function questionsEmail(userId: string) {
  const groups = await groupsOf(userId);
  const lists = await getTodayQuestionsForUser(userId, groups.map((g) => String(g._id)), { includeOverdue: true });
  const unsolved = [...lists.group, ...lists.personal].filter((q) => q.status !== "done" && q.status !== "revised");
  const due = unsolved.filter((q) => !q.overdueDays);
  if (!due.length) return null;

  const overdue = unsolved.length - due.length;
  const count = `${due.length} question${due.length === 1 ? "" : "s"}`;
  const content: EmailContent = {
    heading: `${count} due today`,
    intro: "Assigned for today and still unsolved:",
    items: [
      ...(await Promise.all(
        due.slice(0, 20).map(async (q) => ({
          title: q.content.split("\n")[0],
          link: q.link,
          donePath: await markDonePath(userId, q._id),
        }))
      )),
      ...(due.length > 20 ? [{ title: `...and ${due.length - 20} more` }] : []),
    ],
    ...(overdue ? { note: `You also have ${overdue} overdue.` } : {}),
    button: { label: "Open today's questions", path: "/dashboard" },
  };
  return { subject: `GrowthHub: ${count} due today`, content };
}

/** Mock interviews of this person's groups that start soon. `key` identifies one scheduled time. */
export async function upcomingMockEmails(userId: string, now = new Date()) {
  const emails: { key: string; subject: string; content: EmailContent }[] = [];
  for (const group of await groupsOf(userId)) {
    const round = await MockInterviewRound.findOne({ groupId: group._id }).sort({ roundNumber: -1 }).lean();
    const at = round?.interviewDate;
    if (!at || round.completedAt || at <= now || at.getTime() - now.getTime() > MOCK_LEAD_MS) continue;
    emails.push({
      key: `${String(round._id)}:${at.getTime()}`,
      subject: `GrowthHub: mock interview at ${formatDateTime(at)}`,
      content: {
        heading: "Your mock interview is coming up",
        intro: `${group.name} · ${formatDateTime(at)}`,
        button: { label: "Open mock interviews", path: `/groups/${String(group._id)}/mock-interviews` },
        secondary: { label: "Add to Google Calendar", url: googleCalendarUrl(at) },
      },
    });
  }
  return emails;
}
