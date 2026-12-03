import { useState } from "react";
import { Check, FileText, Globe, MoreVertical, Plus, Presentation, X } from "lucide-react";
import { ConfirmDeleteDialog } from "@/components/confirm-delete.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { cn } from "@/lib/utils.ts";

export type UnifiedViewItem = {
  id: string;
  kind: "board" | "doc" | "web" | "code";
  title: string;
};

function ViewIcon({ kind }: { kind: UnifiedViewItem["kind"] }) {
  if (kind === "board") return <Presentation className="size-3.5 text-primary" />;
  if (kind === "web" || kind === "code") return <Globe className="size-3.5 text-sky-500" />;
  return <FileText className="size-3.5 text-muted-foreground" />;
}

export default function RoomViewSwitcher({
  views,
  activeViewId,
  onSelectView,
  onAddView,
  onCloseView,
  disabled = false,
}: {
  views: UnifiedViewItem[];
  activeViewId: string | null;
  onSelectView: (id: string) => void;
  onAddView: (kind: "board" | "doc" | "web") => void;
  onCloseView?: (id: string) => void;
  disabled?: boolean;
}) {
  const [pendingCloseView, setPendingCloseView] = useState<UnifiedViewItem | null>(null);
  const activeView = views.find((v) => v.id === activeViewId) ?? views[0];

  return (
    <div className="flex items-center gap-1.5">
      {activeView && (
        <span className="hidden items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex">
          <ViewIcon kind={activeView.kind} />
          <span className="max-w-[140px] truncate">{activeView.title}</span>
        </span>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={disabled}
            title="Switch, add, or close views"
            aria-label="Switch, add, or close views"
            className="size-7 cursor-pointer"
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60 bg-background">
          <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Open Views ({views.length})
          </DropdownMenuLabel>
          {views.map((view) => {
            const isActive = view.id === activeView?.id;
            return (
              <div
                key={view.id}
                className={cn(
                  "flex items-center justify-between gap-1 rounded-sm px-2 py-1.5 text-xs hover:bg-muted",
                  isActive && "bg-muted/70 font-medium",
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectView(view.id)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                >
                  <ViewIcon kind={view.kind} />
                  <span className="truncate">{view.title}</span>
                  {isActive && <Check className="ml-auto size-3.5 shrink-0 text-primary" />}
                </button>
                {onCloseView && views.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingCloseView(view);
                    }}
                    title={`Close ${view.title}`}
                    aria-label={`Close ${view.title}`}
                    className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            );
          })}

          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Add View
          </DropdownMenuLabel>
          <DropdownMenuItem className="cursor-pointer gap-2 text-xs" onSelect={() => onAddView("board")}>
            <Plus className="size-3.5 text-primary" />
            <Presentation className="size-3.5" />
            Interactive Screen
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer gap-2 text-xs" onSelect={() => onAddView("doc")}>
            <Plus className="size-3.5 text-primary" />
            <FileText className="size-3.5" />
            Document
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer gap-2 text-xs" onSelect={() => onAddView("web")}>
            <Plus className="size-3.5 text-primary" />
            <Globe className="size-3.5" />
            Browser
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDeleteDialog
        open={pendingCloseView !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCloseView(null);
        }}
        title={`Remove "${pendingCloseView?.title ?? "view"}"?`}
        description="This permanently removes this view and its content."
        confirmLabel="Remove"
        onConfirm={() => {
          if (pendingCloseView && onCloseView) {
            onCloseView(pendingCloseView.id);
          }
          setPendingCloseView(null);
        }}
      />
    </div>
  );
}
