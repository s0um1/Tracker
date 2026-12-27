/** Opens Google Calendar's "new event" screen prefilled with the mock time. */
export function googleCalendarUrl(mockDate: string | Date) {
  const start = new Date(mockDate);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: "GrowthHub mock interview",
    dates: `${fmt(start)}/${fmt(end)}`,
    details: "Group mock interview round. Open GrowthHub to generate questions and score peers.",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
