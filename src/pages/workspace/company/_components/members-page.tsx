import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { PLANS } from "@/convex/lib/plans.ts";
import {
  Check,
  Copy,
  Crown,
  Eye,
  Link2,
  LogOut,
  MailPlus,
  Pencil,
  Phone,
  Shield,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import HumanAvatar from "@/components/human-avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";

type WorkspaceRole = "owner" | "admin" | "member" | "viewer";
type AssignableRole = "admin" | "member" | "viewer";

const ROLE_META: Record<
  WorkspaceRole,
  { label: string; description: string; badgeVariant: "default" | "secondary" | "outline" }
> = {
  owner: {
    label: "Owner",
    description: "Full control over workspace, billing, and all members",
    badgeVariant: "default",
  },
  admin: {
    label: "Admin",
    description: "Can manage members, company brain, and workspace settings",
    badgeVariant: "secondary",
  },
  member: {
    label: "Member",
    description: "Can create & edit agents, project suites, SOPs, and chat",
    badgeVariant: "outline",
  },
  viewer: {
    label: "Viewer",
    description: "Read-only & chat access — cannot edit or delete items",
    badgeVariant: "outline",
  },
};

function RoleIcon({ role }: { role: WorkspaceRole }) {
  if (role === "owner") return <Crown className="size-3.5 text-amber-500" />;
  if (role === "admin") return <Shield className="size-3.5 text-primary" />;
  if (role === "viewer") return <Eye className="size-3.5 text-muted-foreground" />;
  return <User className="size-3.5 text-muted-foreground" />;
}

export default function MembersPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const navigate = useNavigate();

  const data = useQuery(api.members.list, { workspaceId: wsId });
  const billing = useQuery(api.billing.get, { workspaceId: wsId });
  const myRole = data?.myRole as WorkspaceRole | undefined;
  const isAdmin = myRole === "owner" || myRole === "admin";
  const isOwner = myRole === "owner";

  const invites = useQuery(api.members.listInvites, isAdmin ? { workspaceId: wsId } : "skip");
  const memberLimit = billing ? PLANS[billing.plan].limits.members : null;
  const memberCount = data?.members.length ?? 0;
  const pendingCount = invites?.length ?? 0;
  const atSeatLimit = memberLimit !== null && memberCount + pendingCount >= memberLimit;

  const addByEmail = useMutation(api.members.addByEmail);
  const createInvite = useMutation(api.members.createInvite);
  const revokeInvite = useMutation(api.members.revokeInvite);
  const updateRole = useMutation(api.members.updateRole);
  const removeMember = useMutation(api.members.remove);
  const leaveWorkspace = useMutation(api.members.leave);
  const transferOwnership = useMutation(api.members.transferOwnership);
  const updatePhoneNumber = useMutation(api.members.updatePhoneNumber);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AssignableRole>("member");
  const [adding, setAdding] = useState(false);
  const [creatingOpenLink, setCreatingOpenLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [latestInviteLink, setLatestInviteLink] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [editingPhoneUserId, setEditingPhoneUserId] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState("");

  const copyLink = async (token: string) => {
    const url = `${window.location.origin}/invite/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      toast.success("Invite link copied to clipboard");
      setTimeout(() => setCopiedToken((curr) => (curr === token ? null : curr)), 2000);
    } catch {
      toast.error("Could not copy link");
    }
  };

  const handleAddByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;
    setAdding(true);
    setLatestInviteLink(null);
    try {
      const res = await addByEmail({ workspaceId: wsId, email: trimmed, role });
      if (res.status === "added") {
        toast.success(`Added ${res.name ?? res.email} as ${ROLE_META[role].label}`);
        setEmail("");
      } else if (res.status === "already_member") {
        toast.info(`${res.name ?? res.email} is already in this workspace`);
      } else if (res.status === "needs_invite") {
        const url = `${window.location.origin}/invite/${res.token}`;
        setLatestInviteLink(url);
        setEmail("");
        toast.success(`No account found for ${res.email} yet — created a 7-day invite link!`);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not add teammate"));
    } finally {
      setAdding(false);
    }
  };

  const handleCreateOpenLink = async () => {
    setCreatingOpenLink(true);
    try {
      const token = await createInvite({ workspaceId: wsId, role });
      const url = `${window.location.origin}/invite/${token}`;
      setLatestInviteLink(url);
      await navigator.clipboard.writeText(url).catch(() => {});
      toast.success("Open invite link created and copied!");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create invite link"));
    } finally {
      setCreatingOpenLink(false);
    }
  };

  const handleRoleChange = async (userId: Id<"users">, nextRole: AssignableRole) => {
    setBusyUserId(userId);
    try {
      await updateRole({ workspaceId: wsId, userId, role: nextRole });
      toast.success(`Role updated to ${ROLE_META[nextRole].label}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update role"));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemove = async (userId: Id<"users">, label: string) => {
    setBusyUserId(userId);
    try {
      await removeMember({ workspaceId: wsId, userId });
      toast.success(`Removed ${label} from workspace`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not remove member"));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleLeave = async () => {
    try {
      await leaveWorkspace({ workspaceId: wsId });
      toast.success("You left the workspace");
      navigate("/");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not leave workspace"));
    }
  };

  const handleTransferOwnership = async (userId: Id<"users">, label: string) => {
    setBusyUserId(userId);
    try {
      await transferOwnership({ workspaceId: wsId, targetUserId: userId });
      toast.success(`Transferred ownership to ${label}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not transfer ownership"));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSavePhone = async (userId: Id<"users">) => {
    setBusyUserId(userId);
    try {
      await updatePhoneNumber({
        workspaceId: wsId,
        userId,
        phoneNumber: phoneDraft,
      });
      setEditingPhoneUserId(null);
      toast.success(phoneDraft.trim() ? "WhatsApp number saved" : "WhatsApp number cleared");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update phone number"));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRevoke = async (inviteId: Id<"workspaceInvites">) => {
    try {
      await revokeInvite({ inviteId });
      toast.success("Invite revoked");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not revoke invite"));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Team & Permissions" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 md:px-8">
          <div>
            <p className="text-xs font-medium tracking-widest text-primary uppercase">
              Workspace
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <h1 className="font-serif text-3xl font-semibold tracking-tight">
                Team & Permissions
              </h1>
              {memberLimit !== null && (
                <Badge
                  variant="outline"
                  className={
                    atSeatLimit
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                      : ""
                  }
                >
                  {memberCount} / {memberLimit} seats used
                  {pendingCount > 0 ? ` (+${pendingCount} pending)` : ""}
                </Badge>
              )}
            </div>
            <p className="pt-1 text-sm text-muted-foreground">
              Add human teammates by email, set their permissions, and manage pending invitations.
            </p>
          </div>

          {/* Role legend */}
          <div className="grid gap-2 sm:grid-cols-4">
            {(["owner", "admin", "member", "viewer"] as WorkspaceRole[]).map((r) => (
              <div key={r} className="rounded-lg border bg-card/50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <RoleIcon role={r} />
                  <span>{ROLE_META[r].label}</span>
                </div>
                <p className="pt-1 text-[11px] leading-snug text-muted-foreground">
                  {ROLE_META[r].description}
                </p>
              </div>
            ))}
          </div>

          {/* Add teammate card (Owner & Admin) */}
          {isAdmin && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <UserPlus className="size-4 text-primary" />
                  Add teammate
                </CardTitle>
                <CardDescription>
                  Enter an email to add an existing user immediately, or generate a 7-day invite link if they haven't signed up yet.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {atSeatLimit && billing && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                    <span>
                      Your {PLANS[billing.plan].name} plan includes up to {memberLimit} team seats (including pending invites). Upgrade to add more teammates.
                    </span>
                    <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                      <Link to={`/w/${wsId}/billing`}>Upgrade Plan</Link>
                    </Button>
                  </div>
                )}
                <form onSubmit={handleAddByEmail} className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    type="email"
                    required
                    placeholder="colleague@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={adding}
                    className="flex-1"
                  />
                  <Select
                    value={role}
                    onValueChange={(v) => setRole(v as AssignableRole)}
                    disabled={adding}
                  >
                    <SelectTrigger className="w-full sm:w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {isOwner && <SelectItem value="admin">Admin</SelectItem>}
                      <SelectItem value="member">Member</SelectItem>
                      <SelectItem value="viewer">Viewer</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button type="submit" disabled={adding || !email.trim()} className="cursor-pointer">
                    {adding ? <Spinner className="mr-1.5 size-4" /> : <MailPlus className="mr-1.5 size-4" />}
                    Add
                  </Button>
                </form>

                {latestInviteLink && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                    <span className="truncate font-mono text-foreground">{latestInviteLink}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 shrink-0 cursor-pointer gap-1"
                      onClick={() => {
                        void navigator.clipboard.writeText(latestInviteLink);
                        toast.success("Copied invite link!");
                      }}
                    >
                      <Copy className="size-3" /> Copy link
                    </Button>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                  <span>Want to invite someone via WhatsApp or Slack without an email?</span>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    disabled={creatingOpenLink}
                    onClick={() => void handleCreateOpenLink()}
                    className="h-auto cursor-pointer p-0 text-xs"
                  >
                    <Link2 className="mr-1 size-3" />
                    {creatingOpenLink ? "Creating..." : "Create open invite link"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Active Members */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Workspace members {data ? `(${data.members.length})` : ""}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data === undefined ? (
                <div className="space-y-2">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              ) : (
                <ul className="divide-y">
                  {data.members.map((m) => {
                    const mRole = m.role as WorkspaceRole;
                    const isSelf = m.userId === data.myUserId;
                    const canRemove =
                      !isSelf &&
                      mRole !== "owner" &&
                      (isOwner || (myRole === "admin" && mRole !== "admin"));
                    const busy = busyUserId === m.userId;

                    return (
                      <li
                        key={m.membershipId}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <HumanAvatar
                            name={m.name || m.email || "Member"}
                            seed={m.name || m.email || m.userId}
                            size="md"
                            className="size-9"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-medium">
                                {m.name || m.email || "Unnamed user"}
                              </p>
                              {isSelf && (
                                <Badge variant="outline" className="text-[10px]">
                                  You
                                </Badge>
                              )}
                            </div>
                            {m.email && (
                              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                            )}
                            {editingPhoneUserId === m.userId ? (
                              <div className="mt-1.5 flex items-center gap-1.5">
                                <Input
                                  value={phoneDraft}
                                  onChange={(e) => setPhoneDraft(e.target.value)}
                                  placeholder="e.g. 6281234567890"
                                  className="h-7 w-44 text-xs"
                                  disabled={busy}
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => void handleSavePhone(m.userId)}
                                  className="h-7 cursor-pointer px-2 text-xs"
                                >
                                  <Check className="size-3" />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() => setEditingPhoneUserId(null)}
                                  className="h-7 cursor-pointer px-2 text-xs"
                                >
                                  <X className="size-3" />
                                </Button>
                              </div>
                            ) : (
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                <Phone className="size-3" />
                                {m.phoneNumber ? (
                                  <>
                                    <span className="font-mono">+{m.phoneNumber}</span>
                                    <Badge
                                      variant="outline"
                                      className={
                                        mRole === "viewer"
                                          ? "text-[10px] text-muted-foreground"
                                          : "border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-500"
                                      }
                                    >
                                      {mRole === "viewer" ? "External Only" : "WhatsApp Internal"}
                                    </Badge>
                                  </>
                                ) : (
                                  <span>
                                    {mRole === "viewer"
                                      ? "Guest (always External)"
                                      : "No WhatsApp number"}
                                  </span>
                                )}
                                {(isAdmin || isSelf) && mRole !== "viewer" && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPhoneUserId(m.userId);
                                      setPhoneDraft(m.phoneNumber ?? "");
                                    }}
                                    className="inline-flex cursor-pointer items-center gap-1 text-primary hover:underline"
                                  >
                                    <Pencil className="size-2.5" />
                                    {m.phoneNumber ? "Edit" : "Add phone"}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {isOwner && mRole !== "owner" ? (
                            <div className="flex items-center gap-1.5">
                              <Select
                                value={mRole}
                                onValueChange={(v) =>
                                  void handleRoleChange(m.userId, v as AssignableRole)
                                }
                                disabled={busy}
                              >
                                <SelectTrigger className="h-8 w-28 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="admin">Admin</SelectItem>
                                  <SelectItem value="member">Member</SelectItem>
                                  <SelectItem value="viewer">Viewer</SelectItem>
                                </SelectContent>
                              </Select>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                  void handleTransferOwnership(m.userId, m.name || m.email || "user")
                                }
                                title="Transfer workspace ownership to this member"
                                className="h-8 cursor-pointer gap-1 px-2 text-xs"
                              >
                                <Crown className="size-3 text-amber-500" />
                                Make Owner
                              </Button>
                            </div>
                          ) : (
                            <Badge variant={ROLE_META[mRole]?.badgeVariant ?? "outline"} className="gap-1">
                              <RoleIcon role={mRole} />
                              {ROLE_META[mRole]?.label ?? m.role}
                            </Badge>
                          )}

                          {canRemove && (
                            <ConfirmDeleteButton
                              itemName={m.name || m.email || "this member"}
                              itemType="member"
                              title="Remove member?"
                              confirmLabel="Remove"
                              ariaLabel="Remove member"
                              disabled={busy}
                              className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                              onConfirm={() => handleRemove(m.userId, m.name || m.email || "user")}
                            />
                          )}

                          {isSelf && mRole !== "owner" && (
                            <ConfirmDeleteButton
                              size="sm"
                              variant="ghost"
                              title="Leave workspace?"
                              description="You will lose access to this workspace unless an admin invites you back."
                              confirmLabel="Leave"
                              className="h-8 cursor-pointer gap-1 text-xs text-muted-foreground hover:text-destructive"
                              onConfirm={handleLeave}
                            >
                              <LogOut className="size-3.5" /> Leave
                            </ConfirmDeleteButton>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Pending Invites (Owner & Admin) */}
          {isAdmin && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Pending invite links {invites ? `(${invites.length})` : ""}
                </CardTitle>
                <CardDescription>
                  Anyone with an open link (or matching email) can join using the link below.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {invites === undefined ? (
                  <Skeleton className="h-12 w-full" />
                ) : invites.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No pending invites.</p>
                ) : (
                  <ul className="divide-y">
                    {invites.map((inv) => {
                      const invRole = inv.role as WorkspaceRole;
                      const copied = copiedToken === inv.token;
                      return (
                        <li
                          key={inv._id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium">
                                {inv.email ?? "Open invite link"}
                              </span>
                              <Badge variant="outline" className="text-[11px]">
                                {ROLE_META[invRole]?.label ?? inv.role}
                              </Badge>
                              {inv.expired && (
                                <Badge variant="destructive" className="text-[11px]">
                                  Expired
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {inv.expired
                                ? "Expired"
                                : `Expires ${formatDistanceToNow(new Date(inv.expiresAt), { addSuffix: true })}`}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {!inv.expired && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void copyLink(inv.token)}
                                className="h-8 cursor-pointer gap-1 text-xs"
                              >
                                {copied ? (
                                  <>
                                    <Check className="size-3.5 text-emerald-500" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="size-3.5" /> Copy link
                                  </>
                                )}
                              </Button>
                            )}
                            <ConfirmDeleteButton
                              itemName={inv.email ?? "open invite link"}
                              itemType="invite"
                              title="Revoke invite link?"
                              confirmLabel="Revoke"
                              ariaLabel="Revoke invite"
                              className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                              onConfirm={() => handleRevoke(inv._id)}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
