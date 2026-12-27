import { t } from "./i18n.js";
import type { ChatMessage } from "@open-tabletop/core";
import { History } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { ChatExportFormat } from "./workspace-types.js";

const ChatLogDialog = lazy(() => import("./chat-log-dialog.js"));

export interface ChatLogProps {
  campaignId: string;
  currentUserId: string;
  canModerate: boolean;
  messages: readonly ChatMessage[];
  memberNames: ReadonlyMap<string, string>;
  concealedRollIds: ReadonlySet<string>;
  onJump(messageId: string): void;
  onExport(format: ChatExportFormat): Promise<void>;
}

export function ChatLogLauncher(props: ChatLogProps) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="ghost-button small" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <History size={14} aria-hidden="true" />{t("Chat log")}
    </button>
    {open && <Suspense fallback={<span role="status">{t("Opening chat log…")}</span>}>
      <ChatLogDialog {...props} onClose={() => setOpen(false)} />
    </Suspense>}
  </>;
}
