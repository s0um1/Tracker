import { connectToDatabase } from "@/lib/mongodb";
import { isObjectId } from "@/lib/access";
import { verifyUnsubscribe } from "@/lib/session";
import { emailPage } from "@/lib/email-page";
import User from "@/models/User";

async function userFrom(request: Request) {
  const params = new URL(request.url).searchParams;
  const user = params.get("user") ?? "";
  const valid = isObjectId(user) && (await verifyUnsubscribe(user, params.get("sig") ?? ""));
  return valid ? user : null;
}

/** Only shows a button: mail scanners open links, and opening one must not change anything. */
export async function GET(request: Request) {
  if (!(await userFrom(request))) return emailPage("<p>This link isn't valid.</p>", 400);
  return emailPage('<p>Stop the daily reminder emails?</p><form method="post"><button>Unsubscribe</button></form>');
}

/** The button above, and the mail app's own one-click unsubscribe. */
export async function POST(request: Request) {
  const userId = await userFrom(request);
  if (!userId) return emailPage("<p>This link isn't valid.</p>", 400);
  await connectToDatabase();
  await User.updateOne({ _id: userId }, { emailReminders: false, mockReminders: false });
  return emailPage("<p>Done. You won't get reminder emails. You can turn them on again in GrowthHub.</p>");
}
