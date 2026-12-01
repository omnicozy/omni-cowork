import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { LogOut, UserMinus, UserPlus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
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
import AgentAvatar from "@/components/agent-avatar.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { PLANS } from "@/convex/lib/plans.ts";
import TopBar from "../../../_components/top-bar.tsx";
import InviteDialog, { PendingInvites } from "./invite-dialog.tsx";

type Confirm = { kind: "remove"; userId: Id<"users">; name: string } | { kind: "leave" } | null;

export default function MembersPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const navigate = useNavigate();
  const data = useQuery(api.members.list, { workspaceId: wsId });
  const billing = useQuery(api.billing.get, { workspaceId: wsId });
  const updateRole = useMutation(api.members.updateRole);
  const removeMember = useMutation(api.members.remove);
  const leave = useMutation(api.members.leave);
  const [inviting, setInviting] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const run = async (action: () => Promise<unknown>, success: string, fallback: string) => {
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(getErrorMessage(error, fallback));
    }
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    if (confirm.kind === "remove") {
      await run(() => removeMember({ workspaceId: wsId, userId: confirm.userId }), "Member removed", "Could not remove member");
    } else {
      await run(() => leave({ workspaceId: wsId }), "You left the workspace", "Could not leave");
      navigate("/");
    }
    setConfirm(null);
  };

  if (data === undefined) {
    return (
      <div className="flex h-full flex-col">
        <TopBar title="Team & access" />
        <div className="space-y-3 p-8">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>
    );
  }

  const isOwner = data.myRole === "owner";
  const canManage = data.myRole !== "member";
  const seatLimit = billing ? PLANS[billing.plan].limits.members : null;

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Team & access">
        {canManage && (
          <Button size="sm" className="cursor-pointer" onClick={() => setInviting(true)}>
            <UserPlus className="size-4" /> Invite
          </Button>
        )}
      </TopBar>
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl space-y-8 px-4 py-8 md:px-8">
          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight">Team & access</h1>
            <p className="pt-1 text-sm text-muted-foreground">
              People who can sign in to this workspace.
              {seatLimit !== null && ` ${data.members.length} of ${seatLimit} seats used.`}
            </p>
          </div>

          <ul className="divide-y rounded-lg border">
            {data.members.map((m) => {
              const label = m.name ?? m.email ?? "Unknown user";
              const isSelf = m.userId === data.myUserId;
              const canRemove = canManage && !isSelf && m.role !== "owner" && (isOwner || m.role === "member");
              return (
                <li key={m.membershipId} className="flex items-center gap-3 px-4 py-3">
                  <AgentAvatar name={label} color="indigo" className="size-9" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {label} {isSelf && <span className="text-muted-foreground">(you)</span>}
                    </p>
                    {m.email && m.name && <p className="truncate text-xs text-muted-foreground">{m.email}</p>}
                  </div>
                  {isOwner && !isSelf && m.role !== "owner" ? (
                    <Select
                      value={m.role}
                      onValueChange={(role) =>
                        (role === "admin" || role === "member") &&
                        void run(() => updateRole({ workspaceId: wsId, userId: m.userId, role }), "Role updated", "Could not update role")
                      }
                    >
                      <SelectTrigger className="w-28" aria-label={`Role for ${label}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="member">Member</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Badge variant="secondary" className="capitalize">
                      {m.role}
                    </Badge>
                  )}
                  {canRemove && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="cursor-pointer"
                      aria-label={`Remove ${label}`}
                      onClick={() => setConfirm({ kind: "remove", userId: m.userId, name: label })}
                    >
                      <UserMinus className="size-4" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>

          {canManage && <PendingInvites workspaceId={wsId} />}

          <section className="space-y-2 rounded-lg border p-4 text-sm">
            <p className="font-medium">Roles</p>
            <ul className="space-y-1 text-muted-foreground">
              <li><span className="font-medium text-foreground">Owner:</span> everything, including billing and deleting the workspace.</li>
              <li><span className="font-medium text-foreground">Admin:</span> invites and removes members, manages workspace settings.</li>
              <li><span className="font-medium text-foreground">Member:</span> builds agents and uses rooms and knowledge.</li>
            </ul>
          </section>

          {!isOwner && (
            <Button variant="ghost" className="cursor-pointer text-destructive" onClick={() => setConfirm({ kind: "leave" })}>
              <LogOut className="size-4" /> Leave workspace
            </Button>
          )}
        </div>
      </div>

      <InviteDialog workspaceId={wsId} open={inviting} onOpenChange={setInviting} canInviteAdmins={isOwner} />
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === "leave" ? "Leave this workspace?" : `Remove ${confirm?.kind === "remove" ? confirm.name : ""}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "leave"
                ? "You will lose access until someone invites you again."
                : "They lose access right away. Their agents and content stay in the workspace."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirm()}>{confirm?.kind === "leave" ? "Leave" : "Remove"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
