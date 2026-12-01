import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { TRIGGER_CATALOG, TRIGGER_CATEGORIES, type TriggerDef } from "../../_lib/trigger-catalog.ts";

type Props = {
  open: boolean;
  onPick: (def: TriggerDef) => void;
  onClose: () => void;
};

export default function TriggerCatalogDialog({ open, onPick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TRIGGER_CATALOG.filter(
      (t) => (category === "All" || t.category === category) && `${t.name} ${t.description}`.toLowerCase().includes(q),
    );
  }, [query, category]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] gap-4 overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create trigger</DialogTitle>
          <DialogDescription>Choose what wakes this agent up.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps and triggers..."
            aria-label="Search triggers"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TRIGGER_CATEGORIES.map((c) => (
            <Button
              key={c}
              size="sm"
              variant={c === category ? "default" : "secondary"}
              onClick={() => setCategory(c)}
              className="h-7 cursor-pointer px-2.5 text-xs"
            >
              {c}
            </Button>
          ))}
        </div>
        <ul className="grid min-h-0 flex-1 gap-2 overflow-y-auto sm:grid-cols-2">
          {matches.length === 0 && (
            <li className="col-span-full py-8 text-center text-sm text-muted-foreground">No triggers match your search.</li>
          )}
          {matches.map((t) => (
            <li key={t.slug}>
              <button
                type="button"
                onClick={() => onPick(t)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{t.name}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{t.description}</p>
                </div>
                {t.kind === "app" ? (
                  <Badge variant="secondary" className="shrink-0">
                    Coming soon
                  </Badge>
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                )}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
