"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import FormField from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Input";
import { getErrorMessage } from "@/lib/api";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import QuestionDescriptionBlock from "@/components/questions/QuestionDescriptionBlock";
import { splitQuestionFields } from "@/lib/utils";
import { ExternalLink } from "lucide-react";

export default function QuestionPreviewModal({
  open,
  onClose,
  content,
  link,
  notes,
  onSaveNotes,
}: {
  open: boolean;
  onClose: () => void;
  content: string;
  link?: string;
  notes: string;
  onSaveNotes: (notes: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(notes);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await onSaveNotes(draft.trim());
      toast.success("Notes saved");
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't save your notes"));
    } finally {
      setSaving(false);
    }
  };
  const { title, description } = splitQuestionFields(content);

  return (
    <Modal open={open} onClose={onClose} title="Question">
      <div className="space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            Title
          </p>
          <p className="mt-1 text-sm font-semibold text-[var(--foreground)]">{title || "—"}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            Description
          </p>
          {description ? (
            <div className="mt-1">
              <QuestionDescriptionBlock description={description} />
            </div>
          ) : (
            <p className="mt-1 text-sm text-[var(--muted)]">—</p>
          )}
        </div>
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
          >
            Open link
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        ) : (
          <p className="text-sm text-[var(--muted)]">No link attached.</p>
        )}
        <FormField label="Your notes" hint="Only you can see these.">
          <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} rows={4} />
        </FormField>
        <Button className="w-full" onClick={save} loading={saving} disabled={draft.trim() === notes}>
          Save notes
        </Button>
        <Button variant="outline" className="w-full" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}
