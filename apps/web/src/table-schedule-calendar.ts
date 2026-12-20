import type { TableSchedule } from "@open-tabletop/api-contracts";

function dateTime(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeText(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&");
}

/** RFC 5545 limits a physical line to 75 octets including the continuation space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let part = "";
  let used = 0;
  for (const character of line) {
    const width = encoder.encode(character).length;
    if (used + width > 75) {
      lines.push(part);
      part = " ";
      used = 1;
    }
    part += character;
    used += width;
  }
  return [...lines, part].join("\r\n");
}

/** A local calendar file with no attendees, organizer or invitation method. */
export function sessionCalendar(schedule: TableSchedule): string {
  if (schedule.times.length !== 1) throw new Error("Choose a final time before saving a calendar event.");
  const start = schedule.times[0]!;
  const end = new Date(Date.parse(start) + schedule.durationMinutes * 60_000).toISOString();
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//OpenTabletop Engine//Sessions//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", "UID:" + escapeText(schedule.id) + "@opentabletop.local", "DTSTAMP:" + dateTime(schedule.createdAt),
    "DTSTART:" + dateTime(start), "DTEND:" + dateTime(end), "SUMMARY:" + escapeText(schedule.label),
    "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

export function downloadSessionCalendar(schedule: TableSchedule): void {
  const file = new Blob([sessionCalendar(schedule)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "OpenTabletop-" + schedule.times[0]!.slice(0, 10) + ".ics";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
