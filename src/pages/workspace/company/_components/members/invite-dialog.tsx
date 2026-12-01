import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Copy, Link2, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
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
import { Spinner } from "@/components/ui/spinner.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type Role = "admin" | "member";
type Props = { workspaceId: Id<"workspaces">; open: boolean; onOpenChange: (open: boolean) => void; canInviteAdmins: boolean };

export function inviteUrl(token: string): string {
  return `${window.location.origin}/invite/${token}`;
}

export async function copyInvite(token: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(inviteUrl(token));
    toast.success("Invite link copied");
  } catch {
    toast.error("Could not copy. Select the link and copy it manually.");
  }
}

export default function InviteDialog({ workspaceId, open, onOpenChange, canInviteAdmins }: Props) {
  const createInvite = useMutation(api.members.createInvite);
  const [role, setRole] = useState<Role>("member");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  const reset = (next: boolean) => {
    if (!next) {
      setToken(null);
      setEmail("");
      setRole("member");
    }
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      setToken(await createInvite({ workspaceId, role, email: email.trim() || undefined }));
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create invite"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent>
        {token ? (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle className="font-serif">Invite link ready</DialogTitle>
              <DialogDescription>Share this link. It works for 7 days. Email is not sent automatically.</DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input readOnly value={inviteUrl(token)} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" className="cursor-pointer" onClick={() => void copyInvite(token)}>
                <Copy className="size-4" /> Copy
              </Button>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => reset(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="font-serif">Invite a teammate</DialogTitle>
              <DialogDescription>Create a link they can open after signing in.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="invite-email">Email (optional)</Label>
              <Input
                id="invite-email"
                type="email"
                maxLength={200}
                placeholder="example@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">If set, only that address can accept the invite.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Role</Label>
              <Select value={role} onValueChange={(v) => (v === "admin" || v === "member") && setRole(v)}>
                <SelectTrigger id="invite-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member: builds and uses agents</SelectItem>
                  {canInviteAdmins && <SelectItem value="admin">Admin: also manages people and settings</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => reset(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? <Spinner /> : <Link2 className="size-4" />}
                Create link
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function PendingInvites({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const invites = useQuery(api.members.listInvites, { workspaceId });
  const revoke = useMutation(api.members.revokeInvite);
  if (!invites || invites.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-serif text-xl font-semibold">Pending invites</h2>
      <ul className="divide-y rounded-lg border">
        {invites.map((i) => (
          <li key={i._id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{i.email ?? "Anyone with the link"}</p>
              <p className="text-xs text-muted-foreground">
                {i.expired ? "Expired" : `Expires ${new Date(i.expiresAt).toLocaleDateString()}`}
              </p>
            </div>
            <Badge variant="secondary" className="capitalize">
              {i.role}
            </Badge>
            {!i.expired && (
              <Button size="icon" variant="ghost" className="cursor-pointer" aria-label="Copy invite link" onClick={() => void copyInvite(i.token)}>
                <Copy className="size-4" />
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              className="cursor-pointer"
              aria-label="Revoke invite"
              onClick={() => void revoke({ inviteId: i._id }).catch((e: unknown) => toast.error(getErrorMessage(e, "Could not revoke")))}
            >
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
