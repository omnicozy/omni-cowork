import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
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

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

const TEAM_SIZES = ["1-10", "11-50", "51-200", "200+"];

export default function EnterpriseDialog({ open, onOpenChange }: Props) {
  const requestEnterprise = useMutation(api.billing.requestEnterprise);
  const [form, setForm] = useState({ name: "", email: "", company: "", teamSize: TEAM_SIZES[0], message: "" });
  const [submitting, setSubmitting] = useState(false);
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await requestEnterprise(form);
      toast.success("Thanks. Our team will reach out shortly.");
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send your request"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="font-serif">Talk to sales</DialogTitle>
            <DialogDescription>Tell us about your team and we will tailor an Enterprise plan.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ent-name">Name</Label>
              <Input id="ent-name" required maxLength={100} placeholder="John Smith" value={form.name} onChange={(e) => set("name", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ent-email">Work email</Label>
              <Input id="ent-email" type="email" required maxLength={200} placeholder="john@acme.com" value={form.email} onChange={(e) => set("email", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ent-company">Company</Label>
              <Input id="ent-company" required maxLength={100} placeholder="Acme Inc." value={form.company} onChange={(e) => set("company", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ent-size">Team size</Label>
              <select
                id="ent-size"
                value={form.teamSize}
                onChange={(e) => set("teamSize", e.target.value)}
                className="h-9 w-full cursor-pointer rounded-md border bg-background px-3 text-sm"
              >
                {TEAM_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ent-message">What do you need?</Label>
            <Textarea id="ent-message" maxLength={2000} placeholder="Seats, security requirements, timeline" value={form.message} onChange={(e) => set("message", e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Spinner />}
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
