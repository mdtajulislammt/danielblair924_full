"use client";

import ChatModeration from "@/components/Dashboard/chat/ChatModeration";

export default function ClubChatModerationPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-2xl font-semibold leading-7 text-whiteColor">Club Chat</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Review messages from runners, remove anything inappropriate, and manage who can chat.
        </p>
      </div>
      <ChatModeration />
    </div>
  );
}
