import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, Crown, Feather, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CONFIG_LIMITS } from "@/convex/lib/agent_config.ts";
import type { WorkspaceDefaults } from "@/convex/lib/workspace_settings.ts";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Slider } from "@/components/ui/slider.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";
import MyPersonalMemoryCard from "./my-personal-memory-card.tsx";
import WorkspaceChannelsCard from "./workspace-channels-card.tsx";
import WorkspaceConnectionsCard from "./workspace-connections-card.tsx";

const MODELS = [
  { value: "lite", label: "Lite", icon: Feather, note: "Fast and low cost" },
  { value: "pro", label: "Pro", icon: Crown, note: "Best reasoning" },
] as const;

function DefaultsForm({
  workspaceId,
  initial,
}: {
  workspaceId: Id<"workspaces">;
  initial: WorkspaceDefaults;
}) {
  const saveDefaults = useMutation(api.workspaces.saveDefaults);
  const [model, setModel] = useState<"lite" | "pro">(initial.defaultModel);
  const [maxRunsPerDay, setMaxRunsPerDay] = useState(initial.defaultMaxRunsPerDay);
  const [maxStepsPerRun, setMaxStepsPerRun] = useState(initial.defaultMaxStepsPerRun);
  const [saving, setSaving] = useState(false);

  const dirty =
    model !== initial.defaultModel ||
    maxRunsPerDay !== initial.defaultMaxRunsPerDay ||
    maxStepsPerRun !== initial.defaultMaxStepsPerRun;

  const { runsPerDay, stepsPerRun } = CONFIG_LIMITS;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveDefaults({
        workspaceId,
        defaultModel: model,
        defaultMaxRunsPerDay: maxRunsPerDay,
        defaultMaxStepsPerRun: maxStepsPerRun,
      });
      toast.success("Company agent defaults saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save company defaults"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 rounded-xl border bg-card p-6">
      <div>
        <h2 className="text-base font-semibold">Company Agent Defaults</h2>
        <p className="pt-1 text-xs text-muted-foreground">
          Applied to every newly created agent and any existing agent set to inherit company defaults.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Label>Default model</Label>
        <ToggleGroup
          type="single"
          size="sm"
          value={model}
          onValueChange={(v) => (v === "lite" || v === "pro") && setModel(v)}
          className="rounded-md border"
        >
          {MODELS.map((m) => (
            <ToggleGroupItem
              key={m.value}
              value={m.value}
              className="cursor-pointer gap-1.5 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              <m.icon className="size-3.5" />
              {m.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="text-xs text-muted-foreground">
          {MODELS.find((m) => m.value === model)?.note}
        </span>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="default-runs-per-day">Default runs per day</Label>
          <span className="font-mono text-sm tabular-nums">
            {maxRunsPerDay} <span className="text-muted-foreground">runs</span>
          </span>
        </div>
        <Slider
          id="default-runs-per-day"
          aria-label="Default runs per day"
          min={runsPerDay.min}
          max={runsPerDay.max}
          step={10}
          value={[maxRunsPerDay]}
          onValueChange={([v]) => v !== undefined && setMaxRunsPerDay(Math.max(runsPerDay.min, v))}
        />
      </div>

      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="default-steps-per-run">Default steps per run</Label>
          <span className="font-mono text-sm tabular-nums">
            {maxStepsPerRun} <span className="text-muted-foreground">steps</span>
          </span>
        </div>
        <Slider
          id="default-steps-per-run"
          aria-label="Default steps per run"
          min={stepsPerRun.min}
          max={stepsPerRun.max}
          step={1}
          value={[maxStepsPerRun]}
          onValueChange={([v]) => v !== undefined && setMaxStepsPerRun(v)}
        />
      </div>

      <div className="flex items-center justify-end border-t pt-4">
        <Button type="submit" size="sm" disabled={!dirty || saving} className="cursor-pointer">
          {saving && <Spinner />}
          Save defaults
        </Button>
      </div>
    </form>
  );
}

function MyProfileCard({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const user = useQuery(api.users.getCurrentUser);
  const membership = useQuery(api.members.getMyMembership, { workspaceId });
  const setDisplayName = useMutation(api.users.setDisplayName);
  const updatePhoneNumber = useMutation(api.members.updatePhoneNumber);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);

  const currentName = user?.name ?? "";
  const value = nameDraft ?? currentName;
  const dirty = value.trim() !== currentName.trim() && value.trim().length > 0;

  const currentPhone = membership?.phoneNumber ?? "";
  const phoneValue = phoneDraft ?? currentPhone;
  const phoneDirty = phoneValue.replace(/\D/g, "") !== currentPhone.replace(/\D/g, "");
  const isViewer = membership?.role === "viewer";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setSaving(true);
    try {
      await setDisplayName({ name: value.trim() });
      setNameDraft(null);
      toast.success("Display name updated");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update display name"));
    } finally {
      setSaving(false);
    }
  };

  const handleSavePhone = async () => {
    setSavingPhone(true);
    try {
      await updatePhoneNumber({ workspaceId, phoneNumber: phoneValue });
      setPhoneDraft(null);
      toast.success(phoneValue.trim() ? "WhatsApp number saved" : "WhatsApp number cleared");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update WhatsApp number"));
    } finally {
      setSavingPhone(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4 rounded-xl border bg-card p-6">
      <div className="flex items-center gap-2">
        <User className="size-4 text-primary" />
        <h2 className="text-base font-semibold">My Profile</h2>
      </div>
      <p className="text-xs text-muted-foreground">
        Your display name and WhatsApp number are used across the sidebar, Project Suites, and channel clearance.
      </p>
      {user === undefined ? (
        <Skeleton className="h-10 w-full" />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="my-display-name">Display name</Label>
              <div className="flex gap-2">
                <Input
                  id="my-display-name"
                  value={value}
                  maxLength={80}
                  placeholder="Your name"
                  onChange={(e) => setNameDraft(e.target.value)}
                  disabled={saving}
                />
                <Button type="submit" size="sm" disabled={!dirty || saving} className="cursor-pointer">
                  {saving ? <Spinner className="size-4" /> : "Save"}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Account email</Label>
              <Input value={user?.email ?? ""} disabled className="bg-muted/50" />
            </div>
          </div>

          <div className="space-y-1.5 border-t pt-4">
            <Label htmlFor="my-whatsapp-phone">My WhatsApp Number (for Internal Channel Clearance)</Label>
            <div className="flex max-w-md gap-2">
              <Input
                id="my-whatsapp-phone"
                value={phoneValue}
                maxLength={24}
                placeholder="e.g. 6281234567890"
                onChange={(e) => setPhoneDraft(e.target.value)}
                disabled={savingPhone || isViewer}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!phoneDirty || savingPhone || isViewer}
                onClick={() => void handleSavePhone()}
                className="cursor-pointer"
              >
                {savingPhone ? <Spinner className="size-4" /> : "Save"}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {isViewer
                ? "Guest / Viewer accounts always stay External on communication channels."
                : "When you text your company's agents from this number on WhatsApp, they automatically recognize you as a teammate."}
            </p>
          </div>
        </div>
      )}
    </form>
  );
}

export function PersonalSettingsPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Personal Settings" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 md:px-8">
          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight">Personal Settings</h1>
            <p className="pt-1 text-sm text-muted-foreground">
              Manage your display name, WhatsApp clearance number, and private AI style preferences.
            </p>
          </div>
          <MyProfileCard workspaceId={wsId} />
          <MyPersonalMemoryCard workspaceId={wsId} />
        </div>
      </div>
    </div>
  );
}

function DangerZoneCard({
  workspaceId,
  companyName,
}: {
  workspaceId: Id<"workspaces">;
  companyName: string;
}) {
  const navigate = useNavigate();
  const workspaces = useQuery(api.workspaces.listMine, {});
  const removeWorkspace = useMutation(api.workspaces.remove);
  const [open, setOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const [deleting, setDeleting] = useState(false);

  const nameMatches = confirmInput.trim() === companyName.trim();

  const handleDelete = async () => {
    if (!nameMatches || deleting) return;
    setDeleting(true);
    const fallback = workspaces?.find((w) => w._id !== workspaceId);
    try {
      await removeWorkspace({
        workspaceId,
        confirmName: confirmInput.trim(),
      });
      toast.success(`Deleted "${companyName}"`);
      setOpen(false);
      navigate(fallback ? `/w/${fallback._id}` : "/", { replace: true });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not delete company"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-destructive/40 bg-destructive/5 p-6">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-destructive">Danger Zone</h2>
          <p className="text-xs text-muted-foreground">
            Permanently delete <span className="font-medium text-foreground">{companyName}</span>. This removes all AI agents, Company Brain documents, Playbooks &amp; Rules, Project Suites, channel connections, and cancels any active subscription. Billing invoices remain archived for compliance.
          </p>
        </div>
      </div>

      <div className="flex justify-end border-t border-destructive/20 pt-4">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          className="cursor-pointer gap-1.5"
          onClick={() => {
            setConfirmInput("");
            setOpen(true);
          }}
        >
          <Trash2 className="size-3.5" />
          Delete Company
        </Button>
      </div>

      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!deleting) {
            setOpen(next);
            if (!next) setConfirmInput("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {companyName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This action is permanent and cannot be undone. All agents, documents, playbooks,
              rules, projects, and active channel sessions for this company will be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="confirm-delete-company" className="text-xs">
              Type <span className="font-semibold text-foreground">{companyName}</span> to permanently delete this company
            </Label>
            <Input
              id="confirm-delete-company"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder={companyName}
              disabled={deleting}
              autoComplete="off"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer" disabled={deleting}>
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              className="cursor-pointer"
              disabled={!nameMatches || deleting}
              onClick={() => void handleDelete()}
            >
              {deleting && <Spinner className="size-3.5" />}
              Delete company permanently
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function WorkspaceSettingsPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const workspace = useQuery(api.workspaces.get, { workspaceId: wsId });
  const defaults = useQuery(api.workspaces.getDefaults, { workspaceId: wsId });

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Connections & Defaults" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 md:px-8">
          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight">Connections & Defaults</h1>
            <p className="pt-1 text-sm text-muted-foreground">
              Configure workspace connections and company-wide agent defaults.
            </p>
          </div>
          <WorkspaceConnectionsCard workspaceId={wsId} />
          <WorkspaceChannelsCard workspaceId={wsId} />
          <div className="space-y-2">
            {defaults === undefined ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <DefaultsForm key={JSON.stringify(defaults)} workspaceId={wsId} initial={defaults} />
            )}
          </div>
          {workspace?.role === "owner" && (
            <DangerZoneCard workspaceId={wsId} companyName={workspace.name} />
          )}
        </div>
      </div>
    </div>
  );
}
