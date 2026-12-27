import { timingSafeEqual } from "crypto";
import { connectToDatabase } from "@/lib/mongodb";
import { createMailer, emailConfig } from "@/lib/email";
import type { EmailContent } from "@/lib/email-template";
import { unsubscribeSignature } from "@/lib/session";
import { questionsEmail, upcomingMockEmails } from "@/lib/reminders";
import { istDateKey, jsonOk, jsonError, toDateTimeLocalValue } from "@/lib/utils";
import User from "@/models/User";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Run every 15 minutes: today's questions at each person's chosen time, and mock interviews that start soon. */
export async function GET(request: Request) {
  if (!authorized(request)) return jsonError("Unauthorized", 401);
  const config = emailConfig();
  if (!config) return jsonError("Reminders are not configured", 503);
  await connectToDatabase();

  const now = new Date();
  const today = istDateKey(now);
  const [h, m] = toDateTimeLocalValue(now).slice(11).split(":").map(Number);
  const minutes = h * 60 + m;
  const users = await User.find({
    // On by default: only an explicit false (the Settings switch or the unsubscribe link) turns one off.
    $or: [{ emailReminders: { $ne: false } }, { mockReminders: { $ne: false } }],
    email: { $exists: true },
    isGuest: { $ne: true },
  })
    .select("email emailReminders mockReminders reminderMinutes lastReminderOn")
    .lean();

  const sendEmail = createMailer(config);
  let sent = 0;
  let failed = 0;
  // shortcut: one email at a time through Gmail (about 500 a day); move to a mail service past a few hundred users.
  for (const user of users) {
    const userId = String(user._id);
    const unsubscribeUrl = `${config.appUrl}/api/reminders/unsubscribe?user=${userId}&sig=${await unsubscribeSignature(userId)}`;
    const send = async (message: { subject: string; content: EmailContent }) => {
      await sendEmail({
        to: user.email!,
        subject: message.subject,
        content: message.content,
        unsubscribeUrl,
      });
      sent++;
    };
    const fail = (err: unknown) => {
      failed++;
      console.error("[reminders] email failed:", (err as Error).message);
    };

    // Each claim comes before the send, so two overlapping runs can't both send; a failure releases it.
    // "From this time on", so a late or skipped run still reaches people the same day.
    if (user.emailReminders !== false && minutes >= (user.reminderMinutes ?? 20 * 60) && user.lastReminderOn !== today) {
      try {
        const claim = await User.updateOne({ _id: user._id, lastReminderOn: { $ne: today } }, { lastReminderOn: today });
        const message = claim.modifiedCount ? await questionsEmail(userId) : null;
        if (message) await send(message);
      } catch (err) {
        fail(err);
        await User.updateOne({ _id: user._id }, { $unset: { lastReminderOn: 1 } });
      }
    }

    if (user.mockReminders === false) continue;
    for (const mock of await upcomingMockEmails(userId, now)) {
      try {
        const claim = await User.updateOne(
          { _id: user._id, mockRemindersSent: { $ne: mock.key } },
          { $push: { mockRemindersSent: { $each: [mock.key], $slice: -20 } } }
        );
        if (claim.modifiedCount) await send(mock);
      } catch (err) {
        fail(err);
        await User.updateOne({ _id: user._id }, { $pull: { mockRemindersSent: mock.key } });
      }
    }
  }
  return jsonOk({ sent, failed });
}
