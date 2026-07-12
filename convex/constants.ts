/**
 * POC-only tenant binding.
 *
 * TODO(MVP): Replace these constants with an authenticated workspace resolver.
 * Every public function must derive workspaceId/chatIdentity from trusted auth or
 * a server-side integration binding before Constella is opened to other users.
 */
export const DEMO_WORKSPACE_ID = "relaycrew-demo";
export const DEMO_CHAT_IDENTITY = "telegram:1012775573";

export const PUBLIC_JOURNAL_DESTINATION = "public_journal" as const;
