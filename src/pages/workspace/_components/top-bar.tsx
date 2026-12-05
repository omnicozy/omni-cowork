import { useLocation } from "react-router-dom";
import { PanelRightOpen } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { Separator } from "@/components/ui/separator.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useRightPane } from "../_lib/use-right-pane.ts";

export default function TopBar({
  title,
  children,
  hideGlobalToggle = false,
}: {
  title: React.ReactNode;
  children?: React.ReactNode;
  hideGlobalToggle?: boolean;
}) {
  const location = useLocation();
  const rightPane = useRightPane();
  const isLounge = location.pathname.endsWith("/lounge");
  const showReopenToggle = !hideGlobalToggle && !isLounge && Boolean(rightPane && !rightPane.open);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
      <SidebarTrigger className="cursor-pointer" />
      <Separator orientation="vertical" className="h-4!" />
      <div className="min-w-0 flex-1 truncate text-sm font-medium">{title}</div>
      {children}
      {showReopenToggle && rightPane && (
        <Button
          size="icon"
          variant="ghost"
          onClick={() => rightPane.setOpen(true)}
          aria-pressed={rightPane.open}
          aria-label="Open right sidebar"
          title="Open right sidebar"
          className="size-7 cursor-pointer text-muted-foreground hover:text-foreground"
        >
          <PanelRightOpen className="size-4" />
        </Button>
      )}
    </header>
  );
}
