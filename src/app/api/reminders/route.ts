import { withAuth } from "@/lib/api-handler";
import { emailConfig } from "@/lib/email";
import { jsonOk } from "@/lib/utils";

/** Lets Settings say when reminder email isn't set up on this server. */
export const GET = withAuth(async () => jsonOk({ configured: Boolean(emailConfig()) }));
