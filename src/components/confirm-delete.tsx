import { useState } from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";

type ConfirmDeleteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => unknown | Promise<unknown>;
};

export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title = "Confirm deletion",
  description = "This action cannot be undone.",
  confirmLabel = "Delete",
  onConfirm,
}: ConfirmDeleteDialogProps) {
  const [busy, setBusy] = useState(false);

  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => void handleConfirm(e)}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {busy && <Spinner className="mr-1.5 size-3.5" />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type ConfirmDeleteButtonProps = {
  itemName?: string;
  itemType?: string;
  title?: string;
  description?: string;
  confirmLabel?: string;
  ariaLabel?: string;
  onConfirm: () => unknown | Promise<unknown>;
  size?: "icon" | "sm" | "default";
  variant?: "ghost" | "outline" | "destructive" | "secondary";
  className?: string;
  disabled?: boolean;
  children?: React.ReactNode;
};

export function ConfirmDeleteButton({
  itemName,
  itemType = "item",
  title,
  description,
  confirmLabel = "Delete",
  ariaLabel,
  onConfirm,
  size = "icon",
  variant = "ghost",
  className = "cursor-pointer text-muted-foreground hover:text-destructive",
  disabled,
  children,
}: ConfirmDeleteButtonProps) {
  const [open, setOpen] = useState(false);

  const resolvedTitle = title ?? `Delete ${itemType}?`;
  const resolvedDescription =
    description ??
    (itemName
      ? `Are you sure you want to delete "${itemName}"? This cannot be undone.`
      : `Are you sure you want to delete this ${itemType}? This cannot be undone.`);

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        disabled={disabled}
        aria-label={ariaLabel ?? (itemName ? `Delete ${itemName}` : `Delete ${itemType}`)}
        className={className}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        {children ?? <Trash2 className="size-4" />}
      </Button>
      <ConfirmDeleteDialog
        open={open}
        onOpenChange={setOpen}
        title={resolvedTitle}
        description={resolvedDescription}
        confirmLabel={confirmLabel}
        onConfirm={onConfirm}
      />
    </>
  );
}
