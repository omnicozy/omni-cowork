import { useState } from "react";
import { useMutation } from "convex/react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { COMPANY_TEMPLATES } from "@/convex/lib/templates.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

export default function CreateWorkspaceForm({
  onCreated,
}: {
  onCreated?: () => void;
}) {
  const createWorkspace = useMutation(api.workspaces.create);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState<string>("agency");
  const [customerType, setCustomerType] = useState<"b2c" | "b2b" | "both">("both");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      const id = await createWorkspace({
        name,
        templateId: templateId === "blank" ? undefined : templateId,
        customerType,
      });
      setName("");
      onCreated?.();
      navigate(`/w/${id}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create company"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="workspace-name">Company name</Label>
        <Input
          id="workspace-name"
          maxLength={60}
          placeholder="Acme Corp"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label>Customer Focus (for Marketing &amp; AI)</Label>
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: "b2c" as const, label: "B2C (Consumers)" },
            { id: "b2b" as const, label: "B2B (Businesses)" },
            { id: "both" as const, label: "Both" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCustomerType(opt.id)}
              className={cn(
                "cursor-pointer rounded-lg border px-2.5 py-2 text-center text-xs font-medium transition-colors",
                customerType === opt.id
                  ? "border-primary bg-primary/5 text-primary"
                  : "bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label>Business Type / Industry</Label>
        <div className="grid gap-2 sm:grid-cols-2">
          {COMPANY_TEMPLATES.map((tpl) => {
            const active = templateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setTemplateId(tpl.id)}
                className={cn(
                  "cursor-pointer rounded-lg border p-2.5 text-left transition-colors",
                  active ? "border-primary bg-primary/5" : "bg-background hover:border-primary/40",
                )}
              >
                <p className="text-xs font-semibold">{tpl.name}</p>
                <p className="pt-0.5 text-[11px] text-muted-foreground">{tpl.tagline}</p>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setTemplateId("blank")}
            className={cn(
              "cursor-pointer rounded-lg border p-2.5 text-left transition-colors",
              templateId === "blank"
                ? "border-primary bg-primary/5"
                : "bg-background hover:border-primary/40",
            )}
          >
            <p className="text-xs font-semibold">Start blank</p>
            <p className="pt-0.5 text-[11px] text-muted-foreground">
              Build from scratch with your Chief of Staff.
            </p>
          </button>
        </div>
      </div>

      <Button type="submit" className="w-full" disabled={!name.trim() || submitting}>
        {submitting && <Spinner />}
        Create company
      </Button>
    </form>
  );
}
