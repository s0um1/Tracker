import nodemailer from "nodemailer";
import { renderEmail, type EmailContent } from "@/lib/email-template";

/** Reminder email through a Gmail account. Null until configured, which keeps reminders off. */
export function emailConfig() {
  const user = process.env.GMAIL_USER;
  // Google shows app passwords in groups of four; the spaces aren't part of it.
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const appUrl = (process.env.APP_URL || (host ? `https://${host}` : "")).replace(/\/+$/, "");
  return user && pass && appUrl ? { user, pass, appUrl } : null;
}

export function createMailer({ user, pass, appUrl }: NonNullable<ReturnType<typeof emailConfig>>) {
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
    connectionTimeout: 10_000,
    socketTimeout: 10_000,
  });
  return (message: { to: string; subject: string; content: EmailContent; unsubscribeUrl: string }) =>
    transport.sendMail({
      from: { name: "GrowthHub", address: user },
      to: message.to,
      subject: message.subject,
      ...renderEmail(message.content, appUrl, message.unsubscribeUrl),
      headers: {
        "List-Unsubscribe": `<${message.unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });
}
