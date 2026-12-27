"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import Switch from "@/components/ui/Switch";
import Select from "@/components/ui/Select";
import Label from "@/components/ui/Label";
import { useUser } from "@/components/providers/UserProvider";
import { apiGet, getErrorMessage } from "@/lib/api";

const TIMES = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4);
  return {
    value: String(i * 15),
    label: `${h % 12 || 12}:${String((i % 4) * 15).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`,
  };
});

/** "questions" lives in Settings with its send time; "mock" lives on the Mock Interviews page. */
export default function ReminderSettings({ kind, disabled }: { kind: "questions" | "mock"; disabled?: boolean }) {
  const { user, updateUser } = useUser();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ configured: boolean }>("/api/reminders")
      .then((r) => setConfigured(r.configured))
      .catch(() => {});
  }, []);

  const save = async (updates: Parameters<typeof updateUser>[0]) => {
    setBusy(true);
    try {
      await updateUser(updates);
      toast.success("Reminder settings saved");
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't change the reminder"));
    } finally {
      setBusy(false);
    }
  };

  const { key, label, hint } =
    kind === "questions"
      ? ({ key: "emailReminders", label: "Questions assigned for the day", hint: "Only when some are still unsolved." } as const)
      : ({
          key: "mockReminders",
          label: "Email me about mock interviews",
          hint: "Sent about 3 hours before the interview starts.",
        } as const);
  const blocked =
    configured === false
      ? "Reminders aren't set up on this server."
      : !user?.email
        ? "Save an email address in your profile to turn these on."
        : "";

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--muted)]">{blocked || `Sent to ${user?.email}.`}</p>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[var(--foreground)]">{label}</p>
          <p className="text-xs text-[var(--muted)]">
            {hint}
          </p>
        </div>
        <Switch
          checked={Boolean(user?.[key])}
          onCheckedChange={(next) => void save({ [key]: next })}
          disabled={disabled || busy || (!user?.[key] && (!configured || !user?.email))}
          aria-label={label}
        />
      </div>
      {kind === "questions" && (
        <div>
          <Label htmlFor="reminder-time">Send question reminders at (IST)</Label>
          <Select
            id="reminder-time"
            value={String(user?.reminderMinutes ?? 20 * 60)}
            onChange={(v) => void save({ reminderMinutes: Number(v) })}
            disabled={disabled || busy}
            aria-label="Reminder time"
            options={TIMES}
          />
        </div>
      )}
    </div>
  );
}
