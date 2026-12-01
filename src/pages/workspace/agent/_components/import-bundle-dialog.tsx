import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useNavigate } from "react-router-dom";
import { FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function ImportBundleDialog({
  open,
  onOpenChange,
  workspaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: Id<"workspaces">;
}) {
  const navigate = useNavigate();
  const importBundle = useMutation(api.handoffs.importBundleJson);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const res = await importBundle({
        targetWorkspaceId: workspaceId,
        bundleJson: text,
      });
      toast.success("Agent bundle imported");
      onOpenChange(false);
      navigate(`/w/${workspaceId}/agents/${res.agentId}/instructions`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not import agent bundle"));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileUp className="size-4 text-primary" />
            Import Agent Bundle
          </DialogTitle>
          <DialogDescription>
            Upload a <code>.json</code> agent bundle exported from a GrowthAgents Project Factory.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />

        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-8 text-center">
          <Upload className="size-6 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">
            Includes instructions, personality, skills, guardrails, knowledge docs, and eval checks.
          </p>
          <Button
            disabled={importing}
            onClick={() => inputRef.current?.click()}
            className="gap-1.5"
          >
            <Upload className="size-3.5" />
            {importing ? "Importing…" : "Choose Bundle (.json)"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
