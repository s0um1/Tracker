"use client";

import { useDocumentTitle } from "@/lib/use-document-title";
import { useParams } from "next/navigation";
import { useUser } from "@/components/providers/UserProvider";
import GroupMockInterviewsTab from "@/components/groups/GroupMockInterviewsTab";
import ReminderSettings from "@/components/settings/ReminderSettings";
import Card from "@/components/ui/Card";

export default function GroupMockInterviewsPage() {
  const params = useParams();
  const groupId = params.id as string;
  const { user } = useUser();
  useDocumentTitle("Mock interviews");

  return (
    <div className="space-y-4">
      <Card>
        <ReminderSettings kind="mock" disabled={user?.isGuest} />
      </Card>
      <GroupMockInterviewsTab groupId={groupId} currentUserId={user?._id} />
    </div>
  );
}
