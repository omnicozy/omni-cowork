import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import type { ChannelDef } from "../../_lib/channel-catalog.ts";

type Props = {
  channel: ChannelDef | null;
  connected: boolean;
  onToggle: (slug: string) => void;
  onClose: () => void;
};

export default function ChannelDialog({ channel, connected, onToggle, onClose }: Props) {
  return (
    <Dialog open={channel !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        {channel && (
          <>
            <DialogHeader>
              <DialogTitle>{channel.name}</DialogTitle>
              <DialogDescription>{channel.description}</DialogDescription>
            </DialogHeader>
            <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              Preview only. Real {channel.name} connections are not built yet, so this is not saved and does not
              reach {channel.name}.
            </p>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose} className="cursor-pointer">
                Close
              </Button>
              <Button
                variant={connected ? "destructive" : "default"}
                onClick={() => {
                  onToggle(channel.slug);
                  onClose();
                }}
                className="cursor-pointer"
              >
                {connected ? "Disconnect" : `Connect ${channel.name}`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
