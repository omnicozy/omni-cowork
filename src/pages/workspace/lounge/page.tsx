import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { Coffee, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useMediaQuery } from "@/hooks/use-mobile.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import {
  detectComputerLoungeLocale,
  type LoungeLocaleChoice,
} from "@/lib/lounge-locale.ts";
import TopBar from "../_components/top-bar.tsx";
import ResizableRightPane from "../_components/resizable-right-pane.tsx";
import { useLoungeMusic } from "../_lib/use-lounge-music.ts";
import type { RoomComposerPayload } from "../rooms/_components/room-composer.tsx";
import LoungeBarStage, { type LoungeMenuItem } from "./_components/lounge-bar-stage.tsx";
import LoungeChatPanel from "./_components/lounge-chat-panel.tsx";

const ICEBREAKERS_JAKSEL = [
  "🎲 Quick debate: Hotdog itu literally sandwich gak sih, terus sereal itu soup? Defend your answer!",
  "🎲 Coffee break question: Kalau tim kita buka cafe di Jaksel, namanya apa dan signature drink-nya apa?",
  "🎲 Trivia time: Planet apa di tata surya yang muternya searah jarum jam? No peeking ya!",
  "🎲 Would you rather: Gak perlu tidur selamanya, atau bisa teleport ke mana aja tapi cuma seminggu sekali?",
  "🎲 Drop unpopular food opinion kalian dong. No judgment di The Lounge!",
  "🎲 Kalau bisa langsung jago satu hobi non-kerja (masak, gitar, surfing, dll), kalian pilih apa?",
];

const ICEBREAKERS_EN = [
  "🎲 Quick debate: Is a hotdog lowkey a sandwich, and is cereal soup? Defend your take!",
  "🎲 Coffee break question: If our team opened a café, what would we name it and what's the signature drink?",
  "🎲 Trivia time: Which planet in our solar system spins clockwise? No peeking!",
  "🎲 Would you rather: Never need sleep again, or teleport anywhere once a week?",
  "🎲 Drop your most unpopular food opinion. Zero judgment in The Lounge!",
  "🎲 If you could instantly master one non-work hobby (cooking, guitar, surfing), what's the pick?",
];

const BANTER_TOPICS_JAKSEL = [
  "coffee break debate nih! Nanas di atas pizza: genius culinary combo atau literally crime?",
  "quick check-in — apa hal paling random atau lucu yang kalian notice hari ini?",
  "coba pitch satu ide startup yang kedengerannya absurd banget tapi somehow bisa works.",
  "kalau kalian berdua ke-stuck di pulau terpencil dan cuma boleh bawa 3 barang, bawa apa aja?",
];

const BANTER_TOPICS_EN = [
  "coffee break debate! Pineapple on pizza: genius combo or literal crime against dough?",
  "quick vibe check — what's the funniest or most random thing you've noticed today?",
  "pitch a completely unhinged startup idea that somehow might actually work.",
  "if you two were stuck on a desert island with only 3 items, what are you bringing?",
];

export default function LoungePage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const isMobileOrTablet = useMediaQuery("(max-width: 1023px)");

  const ensureLoungeRoom = useMutation(api.rooms.ensureLoungeRoom);
  const resetLoungeRoom = useMutation(api.rooms.resetLoungeRoom);
  const sparkAmbientChitChat = useMutation(api.rooms.sparkAmbientLoungeChitChat);
  const postBartenderNote = useMutation(api.rooms.postBartenderNote);
  const send = useMutation(api.rooms.send);

  const detectedLocale = detectComputerLoungeLocale();
  const [localeChoice, setLocaleChoice] = useState<LoungeLocaleChoice>("auto");
  const isJaksel =
    localeChoice === "id-ID" || (localeChoice === "auto" && detectedLocale.isJaksel);
  const activeLoungeLocale =
    localeChoice === "auto" ? detectedLocale.locale : localeChoice;

  const {
    lofiOn,
    setLofiOn,
    keepPlaying,
    setKeepPlaying,
    shuffle,
    setShuffle,
    nextTrack,
    prevTrack,
    trackTitle,
  } = useLoungeMusic();
  const [loungeRoomId, setLoungeRoomId] = useState<Id<"rooms"> | null>(null);
  const ensuredRef = useRef<string | null>(null);
  const [activeDrinkId, setActiveDrinkId] = useState<string>("espresso");
  const [sending, setSending] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!wsId || ensuredRef.current === wsId) return;
    ensuredRef.current = wsId;
    void ensureLoungeRoom({ workspaceId: wsId })
      .then((id) => setLoungeRoomId(id))
      .catch(() => {
        ensuredRef.current = null;
      });
  }, [wsId, ensureLoungeRoom]);

  const room = useQuery(api.rooms.get, loungeRoomId ? { roomId: loungeRoomId } : "skip");
  const threads = useQuery(
    api.projects.listThreads,
    loungeRoomId ? { roomId: loungeRoomId } : "skip",
  );
  const activeThreadId = threads?.find((t) => t.status === "active")?._id;
  const messages = useQuery(
    api.rooms.listMessages,
    loungeRoomId ? { roomId: loungeRoomId, threadId: activeThreadId } : "skip",
  );

  const participants = room?.participants ?? [];

  // Lazy ambient human-paced chit-chat when The Lounge is open and Lo-fi Vibes is ON.
  const latestMessageId = messages?.at(-1)?._id ?? null;
  const hasLiveReply = Boolean(
    messages?.some((m) => m.status === "pending" || m.status === "streaming"),
  );
  const idleAgentStreak = (() => {
    if (!messages) return 0;
    let count = 0;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i]!;
      if (m.senderType === "user") break;
      if (m.senderType === "agent" && m.status === "done" && m.content.trim()) {
        count += 1;
      }
    }
    return count;
  })();

  useEffect(() => {
    if (!loungeRoomId || !lofiOn || hasLiveReply || sending || participants.length === 0) {
      return;
    }
    if (idleAgentStreak >= 5) return;

    const delayMs = 25_000 + Math.floor(Math.random() * 20_000); // 25–45 seconds of quiet
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      void sparkAmbientChitChat({
        roomId: loungeRoomId,
        threadId: activeThreadId,
        loungeLocale: activeLoungeLocale,
      }).catch(() => {});
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    loungeRoomId,
    activeThreadId,
    lofiOn,
    hasLiveReply,
    sending,
    participants.length,
    latestMessageId,
    idleAgentStreak,
    activeLoungeLocale,
    sparkAmbientChitChat,
  ]);

  const postToLounge = async (text: string, payload?: RoomComposerPayload): Promise<boolean> => {
    if (!loungeRoomId || sending) return false;
    setSending(true);
    try {
      await send({
        roomId: loungeRoomId,
        threadId: activeThreadId,
        content: text,
        imageDataUrl: payload?.imageDataUrl,
        loungeLocale: activeLoungeLocale,
      });
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send message"));
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleOrderDrink = (item: LoungeMenuItem) => {
    setActiveDrinkId(item.id);
    void postToLounge(item.chatText).then((ok) => {
      if (!ok || !loungeRoomId) return;
      window.setTimeout(() => {
        void postBartenderNote({
          roomId: loungeRoomId,
          threadId: activeThreadId,
          content: item.bartenderLine,
        }).catch(() => {});
      }, 900);
    });
  };

  const handleIcebreaker = () => {
    const pool = isJaksel ? ICEBREAKERS_JAKSEL : ICEBREAKERS_EN;
    const prompt = pool[Math.floor(Math.random() * pool.length)]!;
    void postToLounge(prompt);
  };

  const handleSparkBanter = () => {
    if (participants.length === 0) {
      toast.error("Invite at least one agent to spark banter!");
      return;
    }
    const shuffled = [...participants].sort(() => Math.random() - 0.5);
    const chosen = shuffled.slice(0, Math.min(2, shuffled.length));
    const mentions = chosen.map((a) => `@${a.name}`).join(" and ");
    const topics = isJaksel ? BANTER_TOPICS_JAKSEL : BANTER_TOPICS_EN;
    const topic = topics[Math.floor(Math.random() * topics.length)]!;
    void postToLounge(`Hey ${mentions} — ${topic}`);
  };

  const handleReset = async () => {
    if (!loungeRoomId || resetting) return;
    setResetting(true);
    try {
      await resetLoungeRoom({ roomId: loungeRoomId });
      toast.success("Fresh coffee break started!");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not clear lounge"));
    } finally {
      setResetting(false);
    }
  };

  const rightPanel =
    room && loungeRoomId ? (
      <LoungeChatPanel
        workspaceId={wsId}
        roomId={loungeRoomId}
        participants={participants}
        participantUserIds={room.participantUserIds}
        currentPresenter={room.currentPresenter}
        messages={messages}
        sending={sending}
        resetting={resetting}
        onSend={(payload) => postToLounge(payload.text, payload)}
        onReset={() => void handleReset()}
      />
    ) : (
      <div className="h-full bg-[#0b141a] p-4">
        <Skeleton className="h-12 w-full bg-white/10" />
      </div>
    );

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={
            <div className="flex items-center gap-2">
              <Coffee className="size-4 text-amber-500" />
              <span>The Lounge</span>
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-600 dark:text-amber-400"
              >
                Coffee Corner · Off-Duty
              </Badge>
              <button
                type="button"
                onClick={() =>
                  setLocaleChoice((c) =>
                    c === "auto" ? "id-ID" : c === "id-ID" ? "en-US" : "auto",
                  )
                }
                title="Lounge language vibe (Auto follows your computer's local setting)"
                className="hidden cursor-pointer items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition hover:text-foreground sm:inline-flex"
              >
                <span>
                  Vibe:{" "}
                  {localeChoice === "auto"
                    ? `Auto (${detectedLocale.label})`
                    : localeChoice === "id-ID"
                      ? "Jaksel (ID)"
                      : "Millennial (EN)"}
                </span>
              </button>
            </div>
          }
        >
          {isMobileOrTablet && (
            <Sheet>
              <SheetTrigger asChild>
                <Button size="sm" variant="secondary" className="cursor-pointer gap-1.5">
                  <MessageSquare className="size-3.5" /> Lounge Chat
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
                <SheetTitle className="sr-only">The Lounge Chat</SheetTitle>
                <SheetDescription className="sr-only">
                  Casual WhatsApp-style group chat with teammates and agents.
                </SheetDescription>
                {rightPanel}
              </SheetContent>
            </Sheet>
          )}
        </TopBar>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <LoungeBarStage
            activeDrinkId={activeDrinkId}
            disabled={!loungeRoomId || sending}
            lofiOn={lofiOn}
            keepPlaying={keepPlaying}
            shuffle={shuffle}
            trackTitle={trackTitle}
            isJaksel={isJaksel}
            onToggleLofi={() => setLofiOn((v) => !v)}
            onToggleKeepPlaying={() => setKeepPlaying((v) => !v)}
            onToggleShuffle={() => setShuffle((s) => !s)}
            onPrevTrack={prevTrack}
            onNextTrack={nextTrack}
            onOrderDrink={handleOrderDrink}
            onIcebreaker={handleIcebreaker}
            onSparkBanter={handleSparkBanter}
          />
        </div>
      </div>

      {!isMobileOrTablet && (
        <ResizableRightPane ariaLabel="The Lounge WhatsApp-style chat">
          {rightPanel}
        </ResizableRightPane>
      )}
    </div>
  );
}
