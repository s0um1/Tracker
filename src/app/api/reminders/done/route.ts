import { PATCH as updateQuestion } from "@/app/api/practice-questions/[id]/route";
import { isObjectId } from "@/lib/access";
import { emailPage } from "@/lib/email-page";
import { escapeHtml } from "@/lib/email-template";
import { connectToDatabase } from "@/lib/mongodb";
import { verifyMarkDone } from "@/lib/session";
import PracticeQuestion from "@/models/PracticeQuestion";
import QuestionProgress from "@/models/QuestionProgress";

/** The signed link's person and question, or a ready error page. */
async function read(request: Request) {
  const params = new URL(request.url).searchParams;
  const userId = params.get("user") ?? "";
  const questionId = params.get("question") ?? "";
  const valid =
    isObjectId(userId) &&
    isObjectId(questionId) &&
    (await verifyMarkDone(userId, questionId, Number(params.get("expires")), params.get("sig") ?? ""));
  if (!valid) return { error: emailPage("<p>This link has expired or isn't valid. Open GrowthHub instead.</p>", 400) };

  await connectToDatabase();
  const question = await PracticeQuestion.findById(questionId).select("content").lean();
  if (!question) return { error: emailPage("<p>This question no longer exists.</p>", 404) };
  const progress = await QuestionProgress.findOne({ userId, questionId }).select("status").lean();
  return {
    userId,
    questionId,
    title: escapeHtml(question.content.split("\n")[0]),
    solved: progress?.status === "done" || progress?.status === "revised",
  };
}

/** Only asks: mail scanners open links, and opening one must not change anything. */
export async function GET(request: Request) {
  const found = await read(request);
  if (found.error) return found.error;
  if (found.solved) return emailPage(`<p><b>${found.title}</b> is already marked done.</p>`);
  return emailPage(`<p>Mark <b>${found.title}</b> as done?</p><form method="post"><button>Mark done</button></form>`);
}

export async function POST(request: Request) {
  const found = await read(request);
  if (found.error) return found.error;
  // A revised question stays revised.
  if (!found.solved) {
    // Same update as in the app, so permissions, points and streak behave identically.
    const response = await updateQuestion(
      new Request(request.url, { method: "PATCH", headers: { "x-user-id": found.userId }, body: JSON.stringify({ status: "done" }) }),
      { params: Promise.resolve({ id: found.questionId }) }
    );
    if (!response.ok) return emailPage("<p>Couldn't mark it done. Open GrowthHub instead.</p>", response.status);
  }
  return emailPage(`<p><b>${found.title}</b> is marked done.</p>`);
}
