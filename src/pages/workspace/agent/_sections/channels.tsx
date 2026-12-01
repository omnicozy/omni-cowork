import { useState } from "react";
import { useQuery } from "convex/react";
import { ChevronRight, Plus } from "lucide-react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { CHANNELS, type ChannelDef } from "../_lib/channel-catalog.ts";
import ChannelDialog from "../_components/channels/channel-dialog.tsx";
import WhatsAppChannelDialog from "../_components/channels/whatsapp-channel-dialog.tsx";

export default function ChannelsSection() {
  const { agentId } = useParams();
  const id = agentId as Id<"agents">;
  const whatsapp = useQuery(api.channels.getWhatsApp, { agentId: id });
  const [connected, setConnected] = useState<string[]>([]);
  const [selected, setSelected] = useState<ChannelDef | null>(null);
  const [whatsappOpen, setWhatsappOpen] = useState(false);

  const toggle = (slug: string) =>
    setConnected((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));

  const isConnected = (slug: string) => {
    if (slug === "whatsapp") return whatsapp?.status === "connected";
    return connected.includes(slug);
  };

  return (
    <div className="space-y-4">
      <ul className="grid gap-3 sm:grid-cols-2">
        {CHANNELS.map((c) => {
          const active = isConnected(c.slug);
          const subtitle =
            c.slug === "whatsapp" && whatsapp?.status === "connected" && whatsapp.phoneNumber
              ? `Connected: ${whatsapp.phoneNumber}${whatsapp.autoReplyEnabled ? "" : " (Paused)"}`
              : c.slug === "whatsapp" && whatsapp?.status === "qr_ready"
                ? "QR ready — click to scan with your phone"
                : c.description;

          return (
            <li key={c.slug}>
              <button
                type="button"
                onClick={() => {
                  if (c.slug === "whatsapp") setWhatsappOpen(true);
                  else setSelected(c);
                }}
                className="flex w-full cursor-pointer items-center gap-3 rounded-xl border bg-card p-3 text-left hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-sm font-semibold text-white"
                  style={{ backgroundColor: c.color }}
                >
                  {c.name[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{c.name}</span>
                    {active && (
                      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                        Connected
                      </Badge>
                    )}
                    {c.slug !== "whatsapp" && !active && (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Preview
                      </Badge>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => toast("Thanks! Platform suggestions are coming soon.")}
        className="cursor-pointer"
      >
        <Plus className="size-4" /> Suggest a platform
      </Button>

      <WhatsAppChannelDialog
        agentId={id}
        open={whatsappOpen}
        onClose={() => setWhatsappOpen(false)}
      />

      <ChannelDialog
        channel={selected}
        connected={selected ? connected.includes(selected.slug) : false}
        onToggle={toggle}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
