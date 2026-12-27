/** One reminder, described once and rendered as both HTML and plain text. */
export type EmailContent = {
  heading: string;
  intro: string;
  items?: { title: string; link?: string; donePath?: string }[];
  note?: string;
  button: { label: string; path: string };
  secondary?: { label: string; url: string };
};

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Question links are typed by people, so only web addresses become clickable.
const webLink = (link?: string) => (link && /^https?:\/\//i.test(link) ? link : undefined);

const BRAND = "#C45C26";

export function renderEmail(content: EmailContent, appUrl: string, unsubscribeUrl: string) {
  const { heading, intro, items = [], note, button, secondary } = content;
  const url = `${appUrl}${button.path}`;

  const text = [
    heading,
    "",
    intro,
    ...items.flatMap((i) => [
      `- ${i.title}${webLink(i.link) ? ` ${i.link}` : ""}`,
      ...(i.donePath ? [`  Mark done: ${appUrl}${i.donePath}`] : []),
    ]),
    ...(note ? [note] : []),
    "",
    `${button.label}: ${url}`,
    ...(secondary ? [`${secondary.label}: ${secondary.url}`] : []),
    "",
    `Stop these emails: ${unsubscribeUrl}`,
  ].join("\n");

  // Tables and inline styles, because mail apps ignore most other CSS.
  const action = (href: string, label: string, filled: boolean) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;margin-left:8px;border:1px solid ${BRAND};border-radius:8px;padding:6px 14px;background:${filled ? BRAND : "#ffffff"};color:${filled ? "#ffffff" : BRAND};font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap">${label}</a>`;
  const rows = items
    .map((item) => {
      const link = webLink(item.link);
      const actions = [link ? action(link, "Solve", false) : "", item.donePath ? action(`${appUrl}${item.donePath}`, "Mark done", true) : ""].join("");
      return `<tr><td style="padding:12px 0;border-top:1px solid #eee7e1;font-size:15px;color:#1c1917">${escapeHtml(item.title)}</td><td align="right" style="padding:12px 0;border-top:1px solid #eee7e1">${actions}</td></tr>`;
    })
    .join("");

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f2ef;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:${BRAND};padding:20px 28px;color:#ffffff;font-size:18px;font-weight:700">&#9889; GrowthHub</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.3;color:#1c1917">${escapeHtml(heading)}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#57534e">${escapeHtml(intro)}</p>
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>` : ""}
${note ? `<p style="margin:16px 0 0;padding:10px 14px;background:#fdf1e9;border-radius:8px;font-size:14px;color:#9a3f12">${escapeHtml(note)}</p>` : ""}
<p style="margin:24px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:${BRAND};border-radius:10px;padding:13px 24px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${escapeHtml(button.label)}</a></p>
${secondary ? `<p style="margin:14px 0 0"><a href="${escapeHtml(secondary.url)}" style="color:${BRAND};font-size:14px;font-weight:600">${escapeHtml(secondary.label)}</a></p>` : ""}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#8a827c">Reminders are on for your GrowthHub account. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#8a827c">Unsubscribe</a></p>
</td></tr></table></body></html>`;

  return { text, html };
}
