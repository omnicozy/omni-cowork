import { useState } from "react";
import { useMutation } from "convex/react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { AGENT_ROLE_TEMPLATES, findAgentRoleTemplate } from "@/convex/lib/templates.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { DEFAULT_SECTION } from "@/lib/agent-nav.ts";
import { cn } from "@/lib/utils.ts";

type CreateAgentDialogProps = {
  workspaceId: Id<"workspaces">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export default function CreateAgentDialog({ workspaceId, open, onOpenChange }: CreateAgentDialogProps) {
  const createAgent = useMutation(api.agents.create);
  const navigate = useNavigate();
  const [selectedSlug, setSelectedSlug] = useState<string>("blank");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setSelectedSlug("blank");
    setName("");
    setDescription("");
  };

  const pickTemplate = (slug: string) => {
    setSelectedSlug(slug);
    if (slug === "blank") {
      setName("");
      setDescription("");
      return;
    }
    const tpl = findAgentRoleTemplate(slug);
    if (tpl) {
      setName(tpl.name);
      setDescription(tpl.description);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    const tpl = selectedSlug === "blank" ? undefined : findAgentRoleTemplate(selectedSlug);
    try {
      const agentId = await createAgent({
        workspaceId,
        name,
        description,
        instructions: tpl?.instructions,
        starterPrompts: tpl?.starterPrompts,
        tags: tpl?.tags,
        color: tpl?.color,
      });
      onOpenChange(false);
      reset();
      navigate(`/w/${workspaceId}/agents/${agentId}/${DEFAULT_SECTION}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create agent"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} className="space-y-5">
          <DialogHeader>
            <DialogTitle className="font-serif">Hire a new agent</DialogTitle>
            <DialogDescription>
              Pick a role template or start blank—you can refine everything later.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label>Start from a role template</Label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => pickTemplate("blank")}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  selectedSlug === "blank"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                Blank
              </button>
              {AGENT_ROLE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.slug}
                  type="button"
                  onClick={() => pickTemplate(tpl.slug)}
                  className={cn(
                    "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    selectedSlug === tpl.slug
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="agent-name">Name</Label>
            <Input
              id="agent-name"
              autoFocus
              maxLength={60}
              placeholder="Researcher"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="agent-description">Description</Label>
            <Textarea
              id="agent-description"
              maxLength={500}
              placeholder="Finds sources and summarizes market trends."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || submitting}>
              {submitting && <Spinner />}
              Create agent
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
