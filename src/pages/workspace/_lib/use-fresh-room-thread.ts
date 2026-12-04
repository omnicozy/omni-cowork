import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

/**
 * Ensures every newly opened room starts on a real "New chat" thread
 * (reusing an existing empty "New chat" and migrating any legacy threadless messages)
 * instead of an undeletable "Main project chat".
 */
export function useFreshRoomThread(
  roomId: Id<"rooms"> | null | undefined,
  options?: { skip?: boolean },
) {
  const ensureFreshThread = useMutation(api.projects.ensureFreshThread);
  const [threadState, setThreadState] = useState<{
    roomId: Id<"rooms"> | null;
    id: Id<"projectThreads"> | undefined;
  }>({ roomId: null, id: undefined });
  const initRoomRef = useRef<Id<"rooms"> | null>(null);

  useEffect(() => {
    if (!roomId || options?.skip || initRoomRef.current === roomId) return;
    initRoomRef.current = roomId;
    void ensureFreshThread({ roomId })
      .then((freshId) => {
        if (freshId) {
          setThreadState((prev) =>
            prev.roomId === roomId && prev.id !== undefined
              ? prev
              : { roomId, id: freshId },
          );
        }
      })
      .catch(() => {
        initRoomRef.current = null;
      });
  }, [roomId, options?.skip, ensureFreshThread]);

  const threadId = threadState.roomId === roomId ? threadState.id : undefined;

  const selectThread = useCallback(
    (nextId: Id<"projectThreads"> | undefined) => {
      if (!roomId) return;
      if (nextId !== undefined) {
        setThreadState({ roomId, id: nextId });
        return;
      }
      void ensureFreshThread({ roomId }).then((freshId) => {
        setThreadState({ roomId, id: freshId ?? undefined });
      });
    },
    [roomId, ensureFreshThread],
  );

  const resetToFreshThread = useCallback(() => {
    initRoomRef.current = null;
    setThreadState({ roomId: null, id: undefined });
  }, []);

  return { threadId, selectThread, resetToFreshThread };
}
