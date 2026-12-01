"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import {
  AlertCircle,
  Ban,
  Flag,
  MessagesSquare,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AppConfig } from "@/config/app.config";
import { getErrorMessage } from "@/lib/apiResponse";
import { createChatSocket } from "@/lib/chatSocket";
import {
  ChatMessage,
  ChatModerationService,
  ModerationMessage,
} from "@/service/chat/chat.service";

type ConnectionState = "connecting" | "live" | "offline";

const assetUrl = (path: string) =>
  path.startsWith("http") ? path : `${AppConfig().app.url}${path}`;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Live messages arrive without moderation fields; give them defaults. */
const asModeration = (m: ChatMessage): ModerationMessage => ({
  ...m,
  reportCount: 0,
  author: { email: "", isChatBanned: false },
});

export default function ChatModeration() {
  const [messages, setMessages] = useState<ModerationMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [reportedOnly, setReportedOnly] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Filters as seen by socket handlers (they are registered once).
  const filtersRef = useRef({ search: "", reportedOnly: false });
  filtersRef.current = { search: debouncedSearch, reportedOnly };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const fetchMessages = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const page = await ChatModerationService.getMessages({
        search: debouncedSearch || undefined,
        reportedOnly,
      });
      setMessages(page.items);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(getErrorMessage(err, "Could not load chat messages."));
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, reportedOnly]);

  useEffect(() => {
    void fetchMessages();
  }, [fetchMessages]);

  const loadMore = async () => {
    if (!nextCursor) return;
    setIsLoadingMore(true);
    try {
      const page = await ChatModerationService.getMessages({
        search: debouncedSearch || undefined,
        reportedOnly,
        cursor: nextCursor,
      });
      setMessages((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not load older messages."));
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Live feed: watch the room (admins are not counted as online).
  useEffect(() => {
    const socket = createChatSocket();
    if (!socket) {
      setConnection("offline");
      return;
    }

    socket.on("connect", () => {
      setConnection("live");
      socket.emit("chat:join", { watch: true });
    });
    socket.on("disconnect", () => setConnection("connecting"));
    socket.on("connect_error", () => setConnection("offline"));

    socket.on("chat:message", (message: ChatMessage) => {
      const { search: q, reportedOnly: reportedFilter } = filtersRef.current;
      if (reportedFilter) return;
      if (q) {
        const haystack = `${message.content ?? ""} ${message.user.name}`.toLowerCase();
        if (!haystack.includes(q.toLowerCase())) return;
      }
      setMessages((prev) =>
        prev.some((m) => m.id === message.id) ? prev : [asModeration(message), ...prev],
      );
    });

    socket.on("chat:deleted", ({ messageId }: { messageId: string }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, isDeleted: true, content: null, imageUrl: null } : m,
        ),
      );
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  const deleteMessage = async (id: string) => {
    setBusyId(id);
    try {
      await ChatModerationService.deleteMessage(id);
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, isDeleted: true, content: null, imageUrl: null } : m)),
      );
      toast.success("Message deleted.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not delete the message."));
    } finally {
      setBusyId(null);
      setConfirmDeleteId(null);
    }
  };

  const setBan = async (message: ModerationMessage, banned: boolean) => {
    setBusyId(message.id);
    try {
      if (banned) await ChatModerationService.banUser(message.user.id);
      else await ChatModerationService.unbanUser(message.user.id);
      setMessages((prev) =>
        prev.map((m) =>
          m.user.id === message.user.id ? { ...m, author: { ...m.author, isChatBanned: banned } } : m,
        ),
      );
      toast.success(
        banned ? `${message.user.name} was removed from Club Chat.` : `${message.user.name} can chat again.`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update chat access."));
    } finally {
      setBusyId(null);
    }
  };

  const connectionBadge = useMemo(() => {
    const styles: Record<ConnectionState, string> = {
      live: "bg-lime-500/15 text-primaryColor border-lime-700/60",
      connecting: "bg-amber-500/10 text-amber-300 border-amber-700/50",
      offline: "bg-red-500/10 text-red-300 border-red-800/60",
    };
    const labels: Record<ConnectionState, string> = {
      live: "Live",
      connecting: "Reconnecting…",
      offline: "Live feed offline",
    };
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${styles[connection]}`}
        role="status"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            connection === "live" ? "bg-primaryColor animate-pulse" : connection === "connecting" ? "bg-amber-300" : "bg-red-400"
          }`}
        />
        {labels[connection]}
      </span>
    );
  }, [connection]);

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            placeholder="Search messages or members..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search chat messages"
            className="w-full rounded-lg border border-lime-900/60 bg-[#0D1402] py-2 pl-9 pr-3 text-sm text-stone-200 placeholder:text-zinc-500 transition-colors focus:border-primaryColor focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2 self-end sm:self-auto">
          {connectionBadge}
          {([false, true] as const).map((value) => (
            <button
              key={String(value)}
              type="button"
              onClick={() => setReportedOnly(value)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor ${
                reportedOnly === value
                  ? "bg-primaryColor text-stone-950 shadow-[0_0_10px_rgba(161,244,0,0.25)]"
                  : "border border-lime-900/40 bg-lime-950/30 text-stone-300 hover:bg-lime-900/40"
              }`}
            >
              {value ? "Reported" : "All messages"}
            </button>
          ))}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="flex w-full items-center justify-between rounded-xl border border-red-900/60 bg-red-950/30 p-4">
          <div className="flex items-center gap-3 text-sm text-red-400">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchMessages()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-800 bg-red-900/40 px-3 py-1.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-900/60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      <div className="relative w-full overflow-hidden rounded-2xl border border-lime-900/60 bg-radial-[at_97%_0%] from-lime-950 to-stone-950 shadow-2xl">
        {/* Loading skeleton */}
        {isLoading ? (
          <ul className="divide-y divide-lime-900/40" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="flex gap-3 p-4">
                <Skeleton className="h-10 w-10 shrink-0 rounded-full bg-lime-900/30" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40 bg-lime-900/30" />
                  <Skeleton className="h-4 w-3/4 bg-lime-900/20" />
                </div>
              </li>
            ))}
          </ul>
        ) : messages.length === 0 && !error ? (
          /* Empty state */
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <MessagesSquare className="h-10 w-10 text-lime-700" />
            <p className="text-base font-semibold text-stone-200">
              {reportedOnly
                ? "No reported messages"
                : debouncedSearch
                  ? `No messages matching "${debouncedSearch}"`
                  : "No Club Chat messages yet"}
            </p>
            <p className="max-w-sm text-sm text-zinc-400">
              {reportedOnly
                ? "When members report a message it will appear here for review."
                : "Messages from runners appear here in real time."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-lime-900/40">
            {messages.map((message) => {
              const banned = message.author.isChatBanned;
              const isAdminAuthor = message.user.role === "ADMIN" || message.user.role === "SUPERADMIN";
              const busy = busyId === message.id;
              return (
                <li key={message.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                  <div className="flex min-w-0 flex-1 gap-3">
                    {message.user.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={assetUrl(message.user.avatarUrl)}
                        alt=""
                        className="h-10 w-10 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime-900/50 text-sm font-bold text-primaryColor">
                        {message.user.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-semibold text-stone-100">{message.user.name}</span>
                        <span className="rounded-full bg-lime-950/60 px-2 py-0.5 text-[11px] font-medium text-lime-300">
                          {message.user.memberLabel}
                        </span>
                        {banned && (
                          <span className="rounded-full bg-red-950/60 px-2 py-0.5 text-[11px] font-medium text-red-300">
                            Removed from chat
                          </span>
                        )}
                        {message.reportCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                            <Flag className="h-3 w-3" />
                            {message.reportCount} report{message.reportCount > 1 ? "s" : ""}
                          </span>
                        )}
                        <span className="text-xs text-zinc-500">{formatTime(message.createdAt)}</span>
                      </div>
                      {message.author.email && (
                        <p className="truncate text-xs text-zinc-500">{message.author.email}</p>
                      )}
                      {message.replyTo && (
                        <p className="mt-1 truncate border-l-2 border-lime-800 pl-2 text-xs text-zinc-400">
                          Replying to {message.replyTo.userName}:{" "}
                          {message.replyTo.isDeleted
                            ? "message deleted"
                            : message.replyTo.content ?? (message.replyTo.hasImage ? "Photo" : "")}
                        </p>
                      )}
                      {message.isDeleted ? (
                        <p className="mt-1 text-sm italic text-zinc-500">Message deleted</p>
                      ) : (
                        <>
                          {message.content && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-stone-200">
                              {message.content}
                            </p>
                          )}
                          {message.imageUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewImage(assetUrl(message.imageUrl!))}
                              className="mt-2 block overflow-hidden rounded-lg border border-lime-900/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor"
                              aria-label="Open photo"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={assetUrl(message.imageUrl)}
                                alt="Photo shared in Club Chat"
                                className="max-h-48 max-w-full object-cover"
                              />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 self-end sm:self-start">
                    {!message.isDeleted &&
                      (confirmDeleteId === message.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void deleteMessage(message.id)}
                            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
                          >
                            {busy ? "Deleting…" : "Confirm delete"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(message.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-1.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-900/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      ))}
                    {!isAdminAuthor && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void setBan(message, !banned)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 disabled:opacity-50 ${
                          banned
                            ? "border border-lime-800/60 bg-lime-950/40 text-lime-300 hover:bg-lime-900/40 focus-visible:ring-primaryColor"
                            : "border border-amber-900/60 bg-amber-950/30 text-amber-300 hover:bg-amber-900/40 focus-visible:ring-amber-500"
                        }`}
                      >
                        {banned ? <UserCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                        {banned ? "Allow chat" : "Remove from chat"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {!isLoading && nextCursor && (
          <div className="border-t border-lime-900/40 p-4 text-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => void loadMore()}
              className="rounded-lg border border-lime-900/60 bg-lime-950/30 px-4 py-2 text-sm font-semibold text-stone-200 transition-colors hover:bg-lime-900/40 disabled:opacity-50"
            >
              {isLoadingMore ? "Loading…" : "Load older messages"}
            </button>
          </div>
        )}
      </div>

      {/* Image preview */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
          onClick={() => setPreviewImage(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewImage} alt="Photo shared in Club Chat" className="max-h-full max-w-full rounded-xl" />
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            className="absolute right-4 top-4 rounded-full bg-black/60 px-3 py-1.5 text-sm font-semibold text-white hover:bg-black/80"
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}
