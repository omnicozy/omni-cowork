import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowLeft,
  Code2,
  Copy,
  ExternalLink,
  ImagePlus,
  Link2,
  MessageSquare,
  MousePointerClick,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import {
  DEFAULT_ROTATOR_WIDGET_DESIGN,
  ROTATOR_ACCENT_SWATCHES,
  ROTATOR_AVATAR_PRESETS,
  ROTATOR_SURFACE_TONES,
  RotatorPresetIcon,
  RotatorWidgetCard,
  type RotatorAvatarPreset,
  type RotatorAvatarType,
  type RotatorEmbedStyle,
  type RotatorPosition,
  type RotatorSurfaceTone,
  type RotatorWidgetDesign,
} from "@/components/rotator-widget-card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

type RotatorMode = "round_robin" | "random" | "sequential";
type IntakeStatus = "active" | "paused";

type EditableOperator = {
  id: string;
  userId?: string;
  name: string;
  phone: string;
  active: boolean;
  weight: string;
  roleLabel: string;
  avatarStorageId?: string;
  avatarPreviewUrl?: string | null;
};

type EditableWidgetDesign = {
  embedStyle: RotatorEmbedStyle;
  position: RotatorPosition;
  avatarType: RotatorAvatarType;
  avatarPreset: RotatorAvatarPreset;
  avatarStorageId?: string;
  avatarPreviewUrl?: string | null;
  brandName: string;
  greetingTitle: string;
  greetingMessage: string;
  ctaLabel: string;
  accentColor: string;
  surfaceTone: RotatorSurfaceTone;
  showOnlineDot: boolean;
  showOperatorAvatars: boolean;
  useCustomCode: boolean;
  customBubbleHtml: string;
  customHtml: string;
  customCss: string;
};

export type RotatorDesignCopilotDraft = {
  id: string;
  useCustomCode?: boolean;
  customBubbleHtml?: string;
  customHtml?: string;
  customCss?: string;
  embedStyle?: RotatorEmbedStyle;
  position?: RotatorPosition;
  brandName?: string;
  greetingTitle?: string;
  greetingMessage?: string;
  ctaLabel?: string;
  accentColor?: string;
  surfaceTone?: RotatorSurfaceTone;
};

type RotatorFormState = {
  name: string;
  slug: string;
  mode: RotatorMode;
  status: IntakeStatus;
  companyChannelId: string;
  companyPhone: string;
  operators: EditableOperator[];
  messageTemplate: string;
  widgetDesign: EditableWidgetDesign;
};

const MODE_LABELS: Record<RotatorMode, string> = {
  round_robin: "Round Robin",
  random: "Random",
  sequential: "Sequential",
};

const TEMPLATE_VARIABLES = [
  { token: "[oname]", label: "Assigned Rep Name" },
  { token: "[company_number]", label: "Company WhatsApp Number" },
  { token: "[utm_source]", label: "UTM Source" },
  { token: "[utm_medium]", label: "UTM Medium" },
  { token: "[utm_campaign]", label: "UTM Campaign" },
];

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function createEmptyOperator(index: number): EditableOperator {
  return {
    id: `op_${Date.now()}_${index}`,
    name: "",
    phone: "",
    active: true,
    weight: "1",
    roleLabel: "",
    avatarStorageId: undefined,
    avatarPreviewUrl: null,
  };
}

function createDefaultWidgetDesign(): EditableWidgetDesign {
  return {
    embedStyle: DEFAULT_ROTATOR_WIDGET_DESIGN.embedStyle,
    position: DEFAULT_ROTATOR_WIDGET_DESIGN.position,
    avatarType: DEFAULT_ROTATOR_WIDGET_DESIGN.avatarType,
    avatarPreset: DEFAULT_ROTATOR_WIDGET_DESIGN.avatarPreset,
    avatarStorageId: undefined,
    avatarPreviewUrl: null,
    brandName: DEFAULT_ROTATOR_WIDGET_DESIGN.brandName,
    greetingTitle: DEFAULT_ROTATOR_WIDGET_DESIGN.greetingTitle,
    greetingMessage: DEFAULT_ROTATOR_WIDGET_DESIGN.greetingMessage,
    ctaLabel: DEFAULT_ROTATOR_WIDGET_DESIGN.ctaLabel,
    accentColor: DEFAULT_ROTATOR_WIDGET_DESIGN.accentColor,
    surfaceTone: DEFAULT_ROTATOR_WIDGET_DESIGN.surfaceTone,
    showOnlineDot: DEFAULT_ROTATOR_WIDGET_DESIGN.showOnlineDot,
    showOperatorAvatars: DEFAULT_ROTATOR_WIDGET_DESIGN.showOperatorAvatars,
    useCustomCode: false,
    customBubbleHtml: "",
    customHtml: "",
    customCss: "",
  };
}

function buildFloatingEmbedSnippet(
  origin: string,
  slug: string,
  position: RotatorPosition = "bottom_right",
): string {
  const side = position === "bottom_left" ? "left:20px;" : "right:20px;";
  return `<iframe
  id="omni-wa-bubble-${slug}"
  src="${origin}/wa/${slug}?embed=1&view=floating"
  style="position:fixed;bottom:20px;${side}width:76px;height:76px;border:0;z-index:999999;background:transparent;"
  allow="clipboard-write"
></iframe>
<script>
  (function () {
    var el = document.getElementById("omni-wa-bubble-${slug}");
    if (el && window.location.search) {
      var p = new URLSearchParams(window.location.search);
      var u = new URL(el.src);
      ["utm_source", "utm_medium", "utm_campaign", "fbclid", "gclid"].forEach(function (k) {
        var v = p.get(k);
        if (v) u.searchParams.set(k, v);
      });
      el.src = u.toString();
    }
    window.addEventListener("message", function (e) {
      if (!e.data || e.data.type !== "omni-rotator-toggle" || e.data.slug !== "${slug}") return;
      var f = document.getElementById("omni-wa-bubble-${slug}");
      if (!f) return;
      f.style.width = (e.data.width || (e.data.open ? 360 : 76)) + "px";
      f.style.height = (e.data.height || (e.data.open ? 420 : 76)) + "px";
    });
  })();
</script>`;
}

function buildInlineEmbedSnippet(origin: string, slug: string): string {
  return `<iframe
  id="omni-wa-inline-${slug}"
  src="${origin}/wa/${slug}?embed=1&view=inline"
  style="width:100%;max-width:420px;height:320px;border:0;background:transparent;"
  allow="clipboard-write"
></iframe>
<script>
  (function () {
    var el = document.getElementById("omni-wa-inline-${slug}");
    if (el && window.location.search) {
      var p = new URLSearchParams(window.location.search);
      var u = new URL(el.src);
      ["utm_source", "utm_medium", "utm_campaign", "fbclid", "gclid"].forEach(function (k) {
        var v = p.get(k);
        if (v) u.searchParams.set(k, v);
      });
      el.src = u.toString();
    }
    window.addEventListener("message", function (e) {
      if (!e.data || e.data.type !== "omni-rotator-resize" || e.data.slug !== "${slug}") return;
      var f = document.getElementById("omni-wa-inline-${slug}");
      if (f && e.data.height) f.style.height = e.data.height + "px";
    });
  })();
</script>`;
}

function extractWidgetDesign(link: {
  name: string;
  widgetAvatarUrl?: string | null;
  widgetDesign?: {
    embedStyle?: RotatorEmbedStyle;
    position?: RotatorPosition;
    avatarType?: RotatorAvatarType;
    avatarPreset?: RotatorAvatarPreset;
    avatarStorageId?: string;
    brandName?: string;
    greetingTitle?: string;
    greetingMessage?: string;
    ctaLabel?: string;
    accentColor?: string;
    surfaceTone?: RotatorSurfaceTone;
    showOnlineDot?: boolean;
    showOperatorAvatars?: boolean;
    useCustomCode?: boolean;
    customBubbleHtml?: string;
    customHtml?: string;
    customCss?: string;
  };
}): EditableWidgetDesign {
  const wd = link.widgetDesign;
  return {
    embedStyle: wd?.embedStyle ?? DEFAULT_ROTATOR_WIDGET_DESIGN.embedStyle,
    position: wd?.position ?? DEFAULT_ROTATOR_WIDGET_DESIGN.position,
    avatarType:
      wd?.avatarType ??
      (wd?.avatarStorageId ? "upload" : DEFAULT_ROTATOR_WIDGET_DESIGN.avatarType),
    avatarPreset:
      wd?.avatarPreset ?? DEFAULT_ROTATOR_WIDGET_DESIGN.avatarPreset,
    avatarStorageId: wd?.avatarStorageId,
    avatarPreviewUrl: link.widgetAvatarUrl ?? null,
    brandName:
      wd?.brandName ?? link.name ?? DEFAULT_ROTATOR_WIDGET_DESIGN.brandName,
    greetingTitle:
      wd?.greetingTitle ?? DEFAULT_ROTATOR_WIDGET_DESIGN.greetingTitle,
    greetingMessage:
      wd?.greetingMessage ?? DEFAULT_ROTATOR_WIDGET_DESIGN.greetingMessage,
    ctaLabel: wd?.ctaLabel ?? DEFAULT_ROTATOR_WIDGET_DESIGN.ctaLabel,
    accentColor: wd?.accentColor ?? DEFAULT_ROTATOR_WIDGET_DESIGN.accentColor,
    surfaceTone: wd?.surfaceTone ?? DEFAULT_ROTATOR_WIDGET_DESIGN.surfaceTone,
    showOnlineDot:
      wd?.showOnlineDot ?? DEFAULT_ROTATOR_WIDGET_DESIGN.showOnlineDot,
    showOperatorAvatars:
      wd?.showOperatorAvatars ??
      DEFAULT_ROTATOR_WIDGET_DESIGN.showOperatorAvatars,
    useCustomCode: Boolean(wd?.useCustomCode),
    customBubbleHtml: wd?.customBubbleHtml ?? "",
    customHtml: wd?.customHtml ?? "",
    customCss: wd?.customCss ?? "",
  };
}

export default function LinksTab({
  workspaceId,
  highlightLabel,
  copilotDesignDraft,
  onStudioContextChange,
  onFocusCopilot,
}: {
  workspaceId: Id<"workspaces">;
  highlightLabel?: string | null;
  copilotDesignDraft?: RotatorDesignCopilotDraft | null;
  onStudioContextChange?: (summary: string | undefined) => void;
  onFocusCopilot?: () => void;
}) {
  const links = useQuery(api.crm_intake.listRotatorLinks, { workspaceId });
  const channelsData = useQuery(api.channels.listWorkspaceChannels, { workspaceId });
  const membersData = useQuery(api.members.list, { workspaceId });
  const upsertRotatorLink = useMutation(api.crm_intake.upsertRotatorLink);
  const deleteRotatorLink = useMutation(api.crm_intake.deleteRotatorLink);
  const generateRotatorAvatarUploadUrl = useMutation(
    api.crm_intake.generateRotatorAvatarUploadUrl,
  );

  type RotatorLinkItem = NonNullable<typeof links>[number];

  const channels = useMemo(() => channelsData?.channels ?? [], [channelsData]);
  const primaryChannel = useMemo(
    () =>
      channels.find((c) => c.scope === "workspace" && c.status === "connected") ??
      channels.find((c) => c.scope === "workspace") ??
      channels[0] ??
      null,
    [channels],
  );
  const channelPhoneMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of channels) {
      if (c.phoneNumber) map.set(c._id, c.phoneNumber.replace(/\D/g, ""));
    }
    return map;
  }, [channels]);

  const createInitialState = (
    link?: RotatorLinkItem | null,
    defaultChannelId?: string,
    defaultChannelPhone?: string,
  ): RotatorFormState => {
    if (!link) {
      return {
        name: "",
        slug: "",
        mode: "round_robin",
        status: "active",
        companyChannelId: defaultChannelId ?? "custom",
        companyPhone: defaultChannelPhone ?? "",
        operators: [createEmptyOperator(1)],
        messageTemplate:
          "Hi [oname], I'd like to learn more! (Source: [utm_source])",
        widgetDesign: createDefaultWidgetDesign(),
      };
    }

    return {
      name: link.name,
      slug: link.slug,
      mode: link.mode,
      status: link.status,
      companyChannelId:
        link.companyChannelId ??
        (defaultChannelId && !link.companyPhone ? defaultChannelId : "custom"),
      companyPhone: link.companyPhone ?? "",
      operators: link.operators.map((op, idx) => ({
        id: op.id ?? `op_${idx + 1}`,
        userId: op.userId,
        name: op.name,
        phone: op.phone,
        active: op.active ?? true,
        weight: op.weight !== undefined ? String(op.weight) : "1",
        roleLabel: op.roleLabel ?? "",
        avatarStorageId: op.avatarStorageId,
        avatarPreviewUrl: op.avatarUrl ?? null,
      })),
      messageTemplate: link.messageTemplate ?? "",
      widgetDesign: extractWidgetDesign(link),
    };
  };

  const [studioOpen, setStudioOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<"routing" | "widget">("routing");
  const [editingLink, setEditingLink] = useState<RotatorLinkItem | null>(null);
  const [formState, setFormState] = useState<RotatorFormState>(() =>
    createInitialState(),
  );
  const [widgetDesignDirty, setWidgetDesignDirty] = useState(false);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewBubbleOpen, setPreviewBubbleOpen] = useState(true);
  const [uploadingBrandAvatar, setUploadingBrandAvatar] = useState(false);
  const [uploadingOpIndex, setUploadingOpIndex] = useState<number | null>(null);
  const [embedLink, setEmbedLink] = useState<RotatorLinkItem | null>(null);
  const [embedTab, setEmbedTab] = useState<"floating" | "inline">("floating");
  const [showCustomCodeDrawer, setShowCustomCodeDrawer] = useState(false);

  const templateRef = useRef<HTMLTextAreaElement | null>(null);
  const brandAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const lastSyncedWidgetJsonRef = useRef<string>("");
  const lastAppliedDesignDraftIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!copilotDesignDraft || lastAppliedDesignDraftIdRef.current === copilotDesignDraft.id) {
      return;
    }
    lastAppliedDesignDraftIdRef.current = copilotDesignDraft.id;
    setStudioOpen(true);
    setEditorTab("widget");
    setWidgetDesignDirty(true);
    setFormState((prev) => ({
      ...prev,
      widgetDesign: {
        ...prev.widgetDesign,
        ...(copilotDesignDraft.useCustomCode !== undefined
          ? { useCustomCode: copilotDesignDraft.useCustomCode }
          : {}),
        ...(copilotDesignDraft.customBubbleHtml !== undefined
          ? { customBubbleHtml: copilotDesignDraft.customBubbleHtml }
          : {}),
        ...(copilotDesignDraft.customHtml !== undefined
          ? { customHtml: copilotDesignDraft.customHtml }
          : {}),
        ...(copilotDesignDraft.customCss !== undefined
          ? { customCss: copilotDesignDraft.customCss }
          : {}),
        ...(copilotDesignDraft.embedStyle !== undefined
          ? { embedStyle: copilotDesignDraft.embedStyle }
          : {}),
        ...(copilotDesignDraft.position !== undefined
          ? { position: copilotDesignDraft.position }
          : {}),
        ...(copilotDesignDraft.brandName !== undefined
          ? { brandName: copilotDesignDraft.brandName }
          : {}),
        ...(copilotDesignDraft.greetingTitle !== undefined
          ? { greetingTitle: copilotDesignDraft.greetingTitle }
          : {}),
        ...(copilotDesignDraft.greetingMessage !== undefined
          ? { greetingMessage: copilotDesignDraft.greetingMessage }
          : {}),
        ...(copilotDesignDraft.ctaLabel !== undefined
          ? { ctaLabel: copilotDesignDraft.ctaLabel }
          : {}),
        ...(copilotDesignDraft.accentColor !== undefined
          ? { accentColor: copilotDesignDraft.accentColor }
          : {}),
        ...(copilotDesignDraft.surfaceTone !== undefined
          ? { surfaceTone: copilotDesignDraft.surfaceTone }
          : {}),
      },
    }));
  }, [copilotDesignDraft]);

  const openCreateStudio = () => {
    setEditingLink(null);
    setFormState(
      createInitialState(
        null,
        primaryChannel?._id,
        primaryChannel?.phoneNumber?.replace(/\D/g, ""),
      ),
    );
    lastSyncedWidgetJsonRef.current = "";
    setWidgetDesignDirty(false);
    setSlugManuallyEdited(false);
    setEditorTab("routing");
    setPreviewBubbleOpen(true);
    setStudioOpen(true);
  };

  const openEditStudio = (link: RotatorLinkItem) => {
    const initial = createInitialState(
      link,
      primaryChannel?._id,
      primaryChannel?.phoneNumber?.replace(/\D/g, ""),
    );
    setEditingLink(link);
    setFormState(initial);
    lastSyncedWidgetJsonRef.current = JSON.stringify(initial.widgetDesign);
    setWidgetDesignDirty(false);
    setSlugManuallyEdited(true);
    setEditorTab("routing");
    setPreviewBubbleOpen(true);
    setStudioOpen(true);
  };

  const openEmbedDialog = (link: RotatorLinkItem) => {
    setEmbedLink(link);
    setEmbedTab(
      link.widgetDesign?.embedStyle === "inline_card" ? "inline" : "floating",
    );
  };

  const handleCopyUrl = async (slug: string) => {
    const url = `${window.location.origin}/wa/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Rotator URL copied to clipboard");
    } catch {
      toast.error("Could not copy URL");
    }
  };

  const handleNameChange = (name: string) => {
    setFormState((prev) => ({
      ...prev,
      name,
      slug: slugManuallyEdited ? prev.slug : slugify(name),
    }));
  };

  const handleWidgetDesignChange = (patch: Partial<EditableWidgetDesign>) => {
    setWidgetDesignDirty(true);
    setFormState((prev) => ({
      ...prev,
      widgetDesign: {
        ...prev.widgetDesign,
        ...patch,
      },
    }));
  };

  const handleOperatorChange = (
    index: number,
    patch: Partial<EditableOperator>,
  ) => {
    setFormState((prev) => ({
      ...prev,
      operators: prev.operators.map((op, i) =>
        i === index ? { ...op, ...patch } : op,
      ),
    }));
  };

  const handleAddOperator = () => {
    setFormState((prev) => ({
      ...prev,
      operators: [
        ...prev.operators,
        createEmptyOperator(prev.operators.length + 1),
      ],
    }));
  };

  const handleRemoveOperator = (index: number) => {
    setFormState((prev) => ({
      ...prev,
      operators: prev.operators.filter((_, i) => i !== index),
    }));
  };

  const uploadAvatarFile = async (
    file: File,
  ): Promise<{ storageId: string; previewUrl: string }> => {
    if (!file.type.startsWith("image/")) {
      throw new Error("Please select an image file (PNG, JPG, WebP, or SVG).");
    }
    if (file.size > 4 * 1024 * 1024) {
      throw new Error("Image must be smaller than 4 MB.");
    }
    const uploadUrl = await generateRotatorAvatarUploadUrl({ workspaceId });
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    if (!res.ok) {
      throw new Error("Failed to upload avatar image.");
    }
    const data = (await res.json()) as { storageId?: string };
    if (!data.storageId) {
      throw new Error("Upload succeeded but no storage ID was returned.");
    }
    return {
      storageId: data.storageId,
      previewUrl: URL.createObjectURL(file),
    };
  };

  const handleBrandAvatarUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingBrandAvatar(true);
    try {
      const { storageId, previewUrl } = await uploadAvatarFile(file);
      handleWidgetDesignChange({
        avatarType: "upload",
        avatarStorageId: storageId,
        avatarPreviewUrl: previewUrl,
      });
      toast.success("Brand avatar uploaded");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not upload brand avatar"));
    } finally {
      setUploadingBrandAvatar(false);
    }
  };

  const handleOperatorAvatarUpload = async (
    index: number,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingOpIndex(index);
    try {
      const { storageId, previewUrl } = await uploadAvatarFile(file);
      handleOperatorChange(index, {
        avatarStorageId: storageId,
        avatarPreviewUrl: previewUrl,
      });
      toast.success("Operator avatar uploaded");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not upload operator avatar"));
    } finally {
      setUploadingOpIndex(null);
    }
  };

  const handleInsertVariable = (token: string) => {
    const el = templateRef.current;
    if (!el) {
      setFormState((prev) => ({
        ...prev,
        messageTemplate: `${prev.messageTemplate}${token}`,
      }));
      return;
    }

    const start = el.selectionStart ?? formState.messageTemplate.length;
    const end = el.selectionEnd ?? start;
    const next =
      formState.messageTemplate.slice(0, start) +
      token +
      formState.messageTemplate.slice(end);

    setFormState((prev) => ({ ...prev, messageTemplate: next }));
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const destinationPhonePreview = useMemo(() => {
    if (formState.companyChannelId && formState.companyChannelId !== "custom") {
      const chPhone = channelPhoneMap.get(formState.companyChannelId);
      if (chPhone) return chPhone;
    }
    return (
      formState.companyPhone.replace(/\D/g, "") ||
      primaryChannel?.phoneNumber?.replace(/\D/g, "") ||
      ""
    );
  }, [
    formState.companyChannelId,
    formState.companyPhone,
    channelPhoneMap,
    primaryChannel,
  ]);

  const livePreview = useMemo(() => {
    const sampleOp =
      formState.operators.find((op) => op.active && op.name.trim()) ??
      formState.operators[0];
    const oname = sampleOp?.name.trim() || "Alex";
    const companyNumber = destinationPhonePreview || "628111000888";

    return formState.messageTemplate
      .replace(/\[oname\]/gi, oname)
      .replace(/\[company_number\]/gi, companyNumber)
      .replace(/\[onumber\]/gi, companyNumber)
      .replace(/\[utm_source\]/gi, "instagram")
      .replace(/\[utm_medium\]/gi, "cpc")
      .replace(/\[utm_campaign\]/gi, "spring_promo")
      .trim();
  }, [formState.messageTemplate, formState.operators, destinationPhonePreview]);

  const studioWidgetDesign: RotatorWidgetDesign = useMemo(
    () => ({
      embedStyle: formState.widgetDesign.embedStyle,
      position: formState.widgetDesign.position,
      avatarType: formState.widgetDesign.avatarType,
      avatarPreset: formState.widgetDesign.avatarPreset,
      avatarStorageId: formState.widgetDesign.avatarStorageId,
      avatarUrl: formState.widgetDesign.avatarPreviewUrl,
      brandName: formState.widgetDesign.brandName,
      greetingTitle: formState.widgetDesign.greetingTitle,
      greetingMessage: formState.widgetDesign.greetingMessage,
      ctaLabel: formState.widgetDesign.ctaLabel,
      accentColor: formState.widgetDesign.accentColor,
      surfaceTone: formState.widgetDesign.surfaceTone,
      showOnlineDot: formState.widgetDesign.showOnlineDot,
      showOperatorAvatars: formState.widgetDesign.showOperatorAvatars,
      useCustomCode: formState.widgetDesign.useCustomCode,
      customBubbleHtml: formState.widgetDesign.customBubbleHtml,
      customHtml: formState.widgetDesign.customHtml,
      customCss: formState.widgetDesign.customCss,
    }),
    [formState.widgetDesign],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const selectedChannelId =
        formState.companyChannelId && formState.companyChannelId !== "custom"
          ? (formState.companyChannelId as Id<"whatsappChannels">)
          : undefined;
      const wd = formState.widgetDesign;
      const normalizedAccent = /^#[0-9a-fA-F]{6}$/.test(wd.accentColor.trim())
        ? wd.accentColor.trim()
        : DEFAULT_ROTATOR_WIDGET_DESIGN.accentColor;

      await upsertRotatorLink({
        workspaceId,
        rotatorId: editingLink?._id,
        name: formState.name,
        slug: formState.slug,
        mode: formState.mode,
        status: formState.status,
        companyChannelId: selectedChannelId,
        companyPhone: formState.companyPhone.trim() || undefined,
        operators: formState.operators.map((op) => {
          const parsedWeight = Number(op.weight);
          return {
            id: op.id,
            ...(op.userId ? { userId: op.userId as Id<"users"> } : {}),
            name: op.name,
            phone: op.phone,
            active: op.active,
            weight:
              Number.isFinite(parsedWeight) && parsedWeight > 0
                ? parsedWeight
                : undefined,
            ...(op.roleLabel.trim() ? { roleLabel: op.roleLabel.trim() } : {}),
            ...(op.avatarStorageId
              ? { avatarStorageId: op.avatarStorageId as Id<"_storage"> }
              : {}),
          };
        }),
        messageTemplate: formState.messageTemplate.trim() || undefined,
        widgetDesign: {
          embedStyle: wd.embedStyle,
          position: wd.position,
          avatarType: wd.avatarType,
          avatarPreset: wd.avatarPreset,
          ...(wd.avatarStorageId
            ? { avatarStorageId: wd.avatarStorageId as Id<"_storage"> }
            : {}),
          brandName: wd.brandName.trim() || undefined,
          greetingTitle: wd.greetingTitle.trim() || undefined,
          greetingMessage: wd.greetingMessage.trim() || undefined,
          ctaLabel: wd.ctaLabel.trim() || undefined,
          accentColor: normalizedAccent,
          surfaceTone: wd.surfaceTone,
          showOnlineDot: wd.showOnlineDot,
          showOperatorAvatars: wd.showOperatorAvatars,
          useCustomCode: wd.useCustomCode,
          ...(wd.customBubbleHtml.trim()
            ? { customBubbleHtml: wd.customBubbleHtml.trim() }
            : {}),
          ...(wd.customHtml.trim() ? { customHtml: wd.customHtml.trim() } : {}),
          ...(wd.customCss.trim() ? { customCss: wd.customCss.trim() } : {}),
        },
      });
      toast.success(editingLink ? "Rotator link updated" : "Rotator link created");
      setWidgetDesignDirty(false);
      setStudioOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save rotator link"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rotatorId: Id<"crmRotatorLinks">) => {
    try {
      await deleteRotatorLink({ workspaceId, rotatorId });
      toast.success("Rotator link deleted");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete rotator link"));
    }
  };

  // Sync live Studio context up to GrowthCrmPage -> Right-Pane Co-Pilot
  useEffect(() => {
    if (!onStudioContextChange) return;
    if (!studioOpen) {
      const savedSummary =
        links && links.length > 0
          ? links
              .slice(0, 8)
              .map((l) => `${l.name} (/wa/${l.slug}, rotatorId="${l._id}", ${l.status})`)
              .join("; ")
          : "none yet";
      onStudioContextChange(
        `Active Screen: CRM WhatsApp Rotator Links (${links?.length ?? 0} saved: ${savedSummary}). To create or update a rotator link or widget design, use crm_propose_action(actionType="upsert_rotator_link").`,
      );
      return;
    }

    const wd = formState.widgetDesign;
    const rotatorIdLine = editingLink?._id
      ? `rotatorId="${editingLink._id}"`
      : `new unsaved rotator (no rotatorId yet)`;
    onStudioContextChange(
      [
        `Active Screen: CRM Rotator & Widget Talk-to-Design Studio (${rotatorIdLine}).`,
        `Name: "${formState.name || "(untitled)"}" | Slug: "/wa/${formState.slug || "..."}"`,
        `Widget Design: embedStyle="${wd.embedStyle}", useCustomCode=${wd.useCustomCode}, avatarType="${wd.avatarType}", avatarPreset="${wd.avatarPreset}", brandName="${wd.brandName}", greetingTitle="${wd.greetingTitle}", accentColor="${wd.accentColor}", surfaceTone="${wd.surfaceTone}".`,
        `Talk-to-Design Capability: You can write custom HTML/SVG + CSS (including @keyframes animations!) directly into the widget! Use follow_me_crm_navigate(tab="links", rotatorDesignDraft={ useCustomCode: true, customBubbleHtml, customHtml, customCss }) for instant live preview, and crm_propose_action(actionType="upsert_rotator_link"${editingLink?._id ? `, rotatorId="${editingLink._id}"` : ""}, widgetDesign={ useCustomCode: true, customBubbleHtml, customHtml, customCss }) so the user can approve & save. Never use <script> tags; use data-wa-action="open", "close", or "chat" on interactive elements.`,
      ].join("\n"),
    );
  }, [
    onStudioContextChange,
    studioOpen,
    links,
    editingLink?._id,
    formState.name,
    formState.slug,
    formState.widgetDesign,
  ]);

  // Live Co-Pilot sync: update widgetDesign when underlying links query updates
  useEffect(() => {
    if (!studioOpen || !editingLink || !links) return;
    const latest = links.find((l) => l._id === editingLink._id);
    if (!latest) return;
    const incomingDesign = extractWidgetDesign(latest);
    const nextJson = JSON.stringify(incomingDesign);
    if (nextJson === lastSyncedWidgetJsonRef.current) return;
    lastSyncedWidgetJsonRef.current = nextJson;
    if (widgetDesignDirty) return;

    queueMicrotask(() => {
      setEditingLink(latest);
      setFormState((prev) => ({
        ...prev,
        name: latest.name,
        slug: latest.slug,
        mode: latest.mode,
        status: latest.status,
        messageTemplate: latest.messageTemplate ?? prev.messageTemplate,
        widgetDesign: incomingDesign,
      }));
      toast.success("Widget updated from Co-Pilot");
    });
  }, [studioOpen, editingLink, links, widgetDesignDirty]);

  const activeEmbedSnippet = useMemo(() => {
    if (!embedLink) return "";
    const origin = window.location.origin;
    if (embedTab === "inline") {
      return buildInlineEmbedSnippet(origin, embedLink.slug);
    }
    return buildFloatingEmbedSnippet(
      origin,
      embedLink.slug,
      embedLink.widgetDesign?.position ?? "bottom_right",
    );
  }, [embedLink, embedTab]);

  return (
    <>
      {studioOpen ? (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="flex min-h-full flex-col"
        >
          {/* Studio Top Bar */}
          <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur md:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="cursor-pointer gap-1.5"
                onClick={() => setStudioOpen(false)}
                disabled={saving}
              >
                <ArrowLeft className="size-4" />
                <span>Back to Links</span>
              </Button>
              <div className="h-4 w-px bg-border" />
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold">
                  {editingLink ? "Edit Rotator & Widget" : "New Rotator & Widget"}
                </h2>
                {formState.slug && (
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    /wa/{formState.slug}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onFocusCopilot && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="cursor-pointer gap-1.5"
                  onClick={onFocusCopilot}
                >
                  <MessageSquare className="size-3.5 text-primary" />
                  <span>Talk to Design</span>
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="cursor-pointer"
              >
                {saving && <Spinner className="mr-2 size-3.5" />}
                {editingLink ? "Save Changes" : "Create Link"}
              </Button>
            </div>
          </div>

          {/* Two-Column Studio Body */}
          <div className="grid min-h-0 flex-1 lg:grid-cols-[1.15fr_0.85fr]">
            {/* Left Column: Form Controls */}
            <div className="space-y-5 p-4 md:p-6">
                <Tabs
                  value={editorTab}
                  onValueChange={(v) =>
                    setEditorTab(v as "routing" | "widget")
                  }
                >
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="routing" className="cursor-pointer">
                      Routing &amp; Team
                    </TabsTrigger>
                    <TabsTrigger
                      value="widget"
                      className="cursor-pointer gap-1.5"
                    >
                      <Sparkles className="size-3.5" />
                      <span>Widget &amp; Avatar</span>
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="routing" className="mt-4 space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="rotator-name">Title</Label>
                        <Input
                          id="rotator-name"
                          value={formState.name}
                          onChange={(e) => handleNameChange(e.target.value)}
                          placeholder="e.g. Sales Team WhatsApp"
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="rotator-slug">Link URL</Label>
                        <div className="flex items-center rounded-md border bg-muted/40 pl-2.5">
                          <span className="text-xs text-muted-foreground">
                            /wa/
                          </span>
                          <Input
                            id="rotator-slug"
                            value={formState.slug}
                            onChange={(e) => {
                              setSlugManuallyEdited(true);
                              setFormState((prev) => ({
                                ...prev,
                                slug: e.target.value,
                              }));
                            }}
                            placeholder="sales-team"
                            className="border-0 bg-transparent shadow-none focus-visible:ring-0"
                            required
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label>Rotation Mode</Label>
                        <Select
                          value={formState.mode}
                          onValueChange={(val) =>
                            setFormState((prev) => ({
                              ...prev,
                              mode: val as RotatorMode,
                            }))
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="round_robin">
                              Round Robin
                            </SelectItem>
                            <SelectItem value="random">Random</SelectItem>
                            <SelectItem value="sequential">
                              Sequential
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label>Status</Label>
                        <Select
                          value={formState.status}
                          onValueChange={(val) =>
                            setFormState((prev) => ({
                              ...prev,
                              status: val as IntakeStatus,
                            }))
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="paused">Paused</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Company / Sales WhatsApp Destination */}
                    <div className="space-y-3 rounded-lg border bg-muted/30 p-3.5">
                      <div>
                        <Label className="text-xs font-medium">
                          Company / Sales WhatsApp Destination
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Every click opens WhatsApp to this shared Company
                          Inbox number (never the operator&apos;s personal
                          number).
                        </p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">
                            Company WhatsApp Channel
                          </Label>
                          <Select
                            value={formState.companyChannelId}
                            onValueChange={(val) => {
                              const chPhone =
                                val !== "custom"
                                  ? channelPhoneMap.get(val)
                                  : undefined;
                              setFormState((prev) => ({
                                ...prev,
                                companyChannelId: val,
                                ...(chPhone ? { companyPhone: chPhone } : {}),
                              }));
                            }}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select company channel" />
                            </SelectTrigger>
                            <SelectContent>
                              {channels.map((ch) => (
                                <SelectItem key={ch._id} value={ch._id}>
                                  {ch.label}
                                  {ch.phoneNumber
                                    ? ` (${ch.phoneNumber})`
                                    : " (Not connected)"}
                                </SelectItem>
                              ))}
                              <SelectItem value="custom">
                                Custom / Fallback Number
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1">
                          <Label
                            htmlFor="rotator-company-phone"
                            className="text-[11px] text-muted-foreground"
                          >
                            Company WhatsApp # (Fallback)
                          </Label>
                          <Input
                            id="rotator-company-phone"
                            value={formState.companyPhone}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                companyPhone: e.target.value,
                              }))
                            }
                            placeholder="e.g. 628111000888"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Operators */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <Label>
                            Operators (Lead Ownership &amp; Notifications)
                          </Label>
                          <p className="text-[11px] text-muted-foreground">
                            Operators receive WhatsApp alerts when assigned.
                            Optional avatar &amp; role label appear in the
                            widget.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleAddOperator}
                          className="cursor-pointer gap-1"
                        >
                          <Plus className="size-3.5" />
                          <span>Add Operator</span>
                        </Button>
                      </div>

                      <div className="space-y-2.5">
                        {formState.operators.map((op, index) => (
                          <div
                            key={op.id}
                            className="space-y-2.5 rounded-lg border p-3"
                          >
                            {(membersData?.members?.length ?? 0) > 0 && (
                              <Select
                                value={op.userId ?? "custom"}
                                onValueChange={(val) => {
                                  if (val === "custom") {
                                    handleOperatorChange(index, {
                                      userId: undefined,
                                    });
                                    return;
                                  }
                                  const member = membersData?.members.find(
                                    (m) => m.userId === val,
                                  );
                                  handleOperatorChange(index, {
                                    userId: val,
                                    ...(member?.name?.trim()
                                      ? { name: member.name.trim() }
                                      : {}),
                                    ...(member?.phoneNumber?.trim() &&
                                    !op.phone.trim()
                                      ? { phone: member.phoneNumber.trim() }
                                      : {}),
                                  });
                                }}
                              >
                                <SelectTrigger className="h-8 text-xs">
                                  <SelectValue placeholder="Link workspace teammate (optional)" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="custom">
                                    Custom / External Operator
                                  </SelectItem>
                                  {(membersData?.members ?? []).map((m) => (
                                    <SelectItem key={m.userId} value={m.userId}>
                                      Team: {m.name || m.email || "Member"}
                                      {m.phoneNumber
                                        ? ` (${m.phoneNumber})`
                                        : ""}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(140px,1.2fr)_minmax(150px,1.2fr)_88px_auto]">
                              <Input
                                value={op.name}
                                onChange={(e) =>
                                  handleOperatorChange(index, {
                                    name: e.target.value,
                                  })
                                }
                                placeholder="Sales rep or owner name"
                                required
                              />
                              <Input
                                value={op.phone}
                                onChange={(e) =>
                                  handleOperatorChange(index, {
                                    phone: e.target.value,
                                  })
                                }
                                placeholder="WhatsApp # (e.g. 62812...)"
                                required
                              />
                              <Input
                                type="number"
                                min={1}
                                value={op.weight}
                                onChange={(e) =>
                                  handleOperatorChange(index, {
                                    weight: e.target.value,
                                  })
                                }
                                placeholder="Priority"
                                title="Priority / weight"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <Switch
                                  checked={op.active}
                                  onCheckedChange={(checked) =>
                                    handleOperatorChange(index, {
                                      active: checked,
                                    })
                                  }
                                  aria-label={`Toggle ${op.name || "operator"} active`}
                                />
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  disabled={formState.operators.length <= 1}
                                  onClick={() => handleRemoveOperator(index)}
                                  className="cursor-pointer text-muted-foreground hover:text-destructive"
                                  aria-label="Remove operator"
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              </div>
                            </div>

                            {/* Operator Role Label & Optional Avatar Upload */}
                            <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                              <Input
                                value={op.roleLabel}
                                onChange={(e) =>
                                  handleOperatorChange(index, {
                                    roleLabel: e.target.value,
                                  })
                                }
                                placeholder="Role label (e.g. Sales Lead)"
                                className="h-8 flex-1 text-xs"
                              />
                              <div className="flex items-center gap-1.5">
                                {op.avatarPreviewUrl && (
                                  <img
                                    src={op.avatarPreviewUrl}
                                    alt={op.name || "Operator"}
                                    className="size-7 rounded-full border object-cover"
                                  />
                                )}
                                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-muted">
                                  {uploadingOpIndex === index ? (
                                    <Spinner className="size-3.5" />
                                  ) : (
                                    <ImagePlus className="size-3.5 text-muted-foreground" />
                                  )}
                                  <span>
                                    {op.avatarPreviewUrl
                                      ? "Change photo"
                                      : "Avatar"}
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    disabled={uploadingOpIndex === index}
                                    onChange={(e) =>
                                      void handleOperatorAvatarUpload(index, e)
                                    }
                                  />
                                </label>
                                {op.avatarPreviewUrl && (
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="size-7 cursor-pointer text-muted-foreground"
                                    aria-label="Remove operator avatar"
                                    onClick={() =>
                                      handleOperatorChange(index, {
                                        avatarStorageId: undefined,
                                        avatarPreviewUrl: null,
                                      })
                                    }
                                  >
                                    <X className="size-3.5" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Chat Template */}
                    <div className="space-y-2">
                      <Label htmlFor="rotator-template">Chat Template</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {TEMPLATE_VARIABLES.map((v) => (
                          <Button
                            key={v.token}
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 cursor-pointer px-2 font-mono text-xs"
                            onClick={() => handleInsertVariable(v.token)}
                            title={`Insert ${v.label}`}
                          >
                            {v.token}
                          </Button>
                        ))}
                      </div>
                      <Textarea
                        ref={templateRef}
                        id="rotator-template"
                        value={formState.messageTemplate}
                        onChange={(e) =>
                          setFormState((prev) => ({
                            ...prev,
                            messageTemplate: e.target.value,
                          }))
                        }
                        rows={3}
                        placeholder="Hi [oname], I saw your ad on [utm_source]..."
                      />
                    </div>

                    <div className="space-y-1.5 rounded-lg border bg-emerald-500/5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          Live WhatsApp Message Preview
                        </p>
                        <span className="text-[11px] text-muted-foreground">
                          {destinationPhonePreview
                            ? `Opens Company WA: +${destinationPhonePreview}`
                            : "Set a Company WhatsApp channel or number above"}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm">
                        {livePreview || (
                          <span className="text-muted-foreground italic">
                            No pre-filled message configured.
                          </span>
                        )}
                      </p>
                    </div>
                  </TabsContent>

                  <TabsContent value="widget" className="mt-4 space-y-5">
                    {/* Embed Style & Position */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label>Default Embed Style</Label>
                        <Select
                          value={formState.widgetDesign.embedStyle}
                          onValueChange={(val) =>
                            handleWidgetDesignChange({
                              embedStyle: val as RotatorEmbedStyle,
                            })
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="floating_bubble">
                              Floating Bubble
                            </SelectItem>
                            <SelectItem value="inline_card">
                              Inline Card
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label>Corner Position (Floating)</Label>
                        <Select
                          value={formState.widgetDesign.position}
                          onValueChange={(val) =>
                            handleWidgetDesignChange({
                              position: val as RotatorPosition,
                            })
                          }
                          disabled={
                            formState.widgetDesign.embedStyle === "inline_card"
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="bottom_right">
                              Bottom Right
                            </SelectItem>
                            <SelectItem value="bottom_left">
                              Bottom Left
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Avatar Mode: Preset Icon or Upload */}
                    <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label className="text-xs font-medium">
                          Brand Avatar
                        </Label>
                        <div className="inline-flex rounded-md border bg-background p-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleWidgetDesignChange({ avatarType: "preset" })
                            }
                            className={cn(
                              "cursor-pointer rounded-xs px-2.5 py-1 text-xs font-medium transition-colors",
                              formState.widgetDesign.avatarType === "preset"
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Preset Icon
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleWidgetDesignChange({ avatarType: "upload" })
                            }
                            className={cn(
                              "cursor-pointer rounded-xs px-2.5 py-1 text-xs font-medium transition-colors",
                              formState.widgetDesign.avatarType === "upload"
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Custom Image
                          </button>
                        </div>
                      </div>

                      {formState.widgetDesign.avatarType === "preset" ? (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {ROTATOR_AVATAR_PRESETS.map((preset) => {
                            const selected =
                              formState.widgetDesign.avatarPreset === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                  handleWidgetDesignChange({
                                    avatarType: "preset",
                                    avatarPreset: preset.id,
                                  })
                                }
                                className={cn(
                                  "flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border p-2.5 text-xs font-medium transition-all",
                                  selected
                                    ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
                                    : "bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                                )}
                              >
                                <RotatorPresetIcon
                                  preset={preset.id}
                                  className="size-5"
                                />
                                <span>{preset.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-background">
                            {formState.widgetDesign.avatarPreviewUrl ? (
                              <img
                                src={formState.widgetDesign.avatarPreviewUrl}
                                alt="Brand avatar preview"
                                className="size-full object-cover"
                              />
                            ) : (
                              <ImagePlus className="size-5 text-muted-foreground" />
                            )}
                          </div>
                          <div className="flex flex-1 flex-wrap items-center gap-2">
                            <input
                              ref={brandAvatarInputRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => void handleBrandAvatarUpload(e)}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={uploadingBrandAvatar}
                              onClick={() =>
                                brandAvatarInputRef.current?.click()
                              }
                              className="cursor-pointer gap-1.5"
                            >
                              {uploadingBrandAvatar ? (
                                <Spinner className="size-3.5" />
                              ) : (
                                <ImagePlus className="size-3.5" />
                              )}
                              <span>
                                {formState.widgetDesign.avatarPreviewUrl
                                  ? "Replace Image"
                                  : "Upload Image"}
                              </span>
                            </Button>
                            {formState.widgetDesign.avatarPreviewUrl && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleWidgetDesignChange({
                                    avatarType: "preset",
                                    avatarStorageId: undefined,
                                    avatarPreviewUrl: null,
                                  })
                                }
                                className="cursor-pointer text-muted-foreground"
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Copy & Messaging */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="widget-brand-name">Brand Name</Label>
                        <Input
                          id="widget-brand-name"
                          value={formState.widgetDesign.brandName}
                          onChange={(e) =>
                            handleWidgetDesignChange({
                              brandName: e.target.value,
                            })
                          }
                          placeholder="Acme Sales Desk"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="widget-cta-label">
                          CTA Button Label
                        </Label>
                        <Input
                          id="widget-cta-label"
                          value={formState.widgetDesign.ctaLabel}
                          onChange={(e) =>
                            handleWidgetDesignChange({
                              ctaLabel: e.target.value,
                            })
                          }
                          placeholder="Chat on WhatsApp"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="widget-greeting-title">
                        Greeting Title
                      </Label>
                      <Input
                        id="widget-greeting-title"
                        value={formState.widgetDesign.greetingTitle}
                        onChange={(e) =>
                          handleWidgetDesignChange({
                            greetingTitle: e.target.value,
                          })
                        }
                        placeholder="Chat with our team"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="widget-greeting-message">
                        Greeting Message
                      </Label>
                      <Textarea
                        id="widget-greeting-message"
                        rows={2}
                        value={formState.widgetDesign.greetingMessage}
                        onChange={(e) =>
                          handleWidgetDesignChange({
                            greetingMessage: e.target.value,
                          })
                        }
                        placeholder="Have a question? Tap below to start a WhatsApp chat."
                      />
                    </div>

                    {/* Theme: Accent Color & Surface Tone */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Accent Color</Label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ROTATOR_ACCENT_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Select color ${hex}`}
                              onClick={() =>
                                handleWidgetDesignChange({ accentColor: hex })
                              }
                              className={cn(
                                "size-6 cursor-pointer rounded-full border transition-transform hover:scale-110",
                                formState.widgetDesign.accentColor.toLowerCase() ===
                                  hex.toLowerCase()
                                  ? "ring-2 ring-primary ring-offset-2"
                                  : "",
                              )}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          <input
                            type="color"
                            value={
                              /^#[0-9a-fA-F]{6}$/.test(
                                formState.widgetDesign.accentColor,
                              )
                                ? formState.widgetDesign.accentColor
                                : "#16a34a"
                            }
                            onChange={(e) =>
                              handleWidgetDesignChange({
                                accentColor: e.target.value,
                              })
                            }
                            className="h-7 w-9 cursor-pointer rounded border bg-transparent p-0.5"
                            aria-label="Custom accent color"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label>Surface Tone</Label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {ROTATOR_SURFACE_TONES.map((tone) => (
                            <button
                              key={tone.id}
                              type="button"
                              onClick={() =>
                                handleWidgetDesignChange({
                                  surfaceTone: tone.id,
                                })
                              }
                              className={cn(
                                "cursor-pointer rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                                formState.widgetDesign.surfaceTone === tone.id
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "bg-background text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {tone.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Toggles */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                        <div>
                          <p className="text-xs font-medium">Show Online Dot</p>
                          <p className="text-[11px] text-muted-foreground">
                            Green availability badge
                          </p>
                        </div>
                        <Switch
                          checked={formState.widgetDesign.showOnlineDot}
                          onCheckedChange={(checked) =>
                            handleWidgetDesignChange({
                              showOnlineDot: checked,
                            })
                          }
                        />
                      </div>

                      <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                        <div>
                          <p className="text-xs font-medium">
                            Show Rep Avatars
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Active operator strip
                          </p>
                        </div>
                        <Switch
                          checked={formState.widgetDesign.showOperatorAvatars}
                          onCheckedChange={(checked) =>
                            handleWidgetDesignChange({
                              showOperatorAvatars: checked,
                            })
                          }
                        />
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </div>

              {/* Right Column: Live Widget Studio Preview */}
              <div className="flex flex-col justify-between border-t bg-muted/30 p-5 lg:border-t-0 lg:border-l">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Live Widget Preview
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[11px] text-muted-foreground">
                          {formState.widgetDesign.embedStyle === "inline_card"
                            ? "Inline Card"
                            : "Floating Bubble"}
                        </p>
                        {formState.widgetDesign.useCustomCode && (
                          <Badge variant="secondary" className="text-[10px]">
                            Custom AI HTML/CSS
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {formState.widgetDesign.useCustomCode && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 cursor-pointer px-2 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            handleWidgetDesignChange({ useCustomCode: false });
                            toast.info("Reset to standard widget controls");
                          }}
                        >
                          Reset to Standard
                        </Button>
                      )}
                      {formState.widgetDesign.embedStyle ===
                        "floating_bubble" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 cursor-pointer text-xs"
                          onClick={() => setPreviewBubbleOpen((prev) => !prev)}
                        >
                          {previewBubbleOpen ? "Show Bubble" : "Show Card"}
                        </Button>
                      )}
                    </div>
                  </div>

                  <div
                    className={cn(
                      "flex min-h-[340px] w-full flex-col justify-end rounded-xl border border-dashed bg-slate-100/80 p-4 dark:bg-slate-900/50",
                      formState.widgetDesign.embedStyle === "inline_card"
                        ? "items-center justify-center"
                        : formState.widgetDesign.position === "bottom_left"
                          ? "items-start"
                          : "items-end",
                    )}
                  >
                    <RotatorWidgetCard
                      design={studioWidgetDesign}
                      fallbackName={formState.name || "WhatsApp Desk"}
                      operators={formState.operators.map((op) => ({
                        id: op.id,
                        name: op.name || "Team Rep",
                        roleLabel: op.roleLabel,
                        avatarUrl: op.avatarPreviewUrl,
                        active: op.active,
                      }))}
                      mode={
                        formState.widgetDesign.embedStyle === "inline_card"
                          ? "inline"
                          : "floating"
                      }
                      open={
                        formState.widgetDesign.embedStyle === "inline_card"
                          ? true
                          : previewBubbleOpen
                      }
                      onOpenChange={setPreviewBubbleOpen}
                      previewMode
                    />
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-muted-foreground">
                      Operator phone numbers are never exposed in the public widget.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 cursor-pointer px-2 text-[11px]"
                      onClick={() => setShowCustomCodeDrawer((prev) => !prev)}
                    >
                      {showCustomCodeDrawer ? "Hide HTML/CSS" : "Custom HTML/CSS"}
                    </Button>
                  </div>

                  {showCustomCodeDrawer && (
                    <div className="space-y-2 rounded-lg border bg-background p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-medium">
                          Custom Bubble HTML (SVG / Animation)
                        </Label>
                        <Button
                          type="button"
                          size="sm"
                          variant={formState.widgetDesign.useCustomCode ? "default" : "outline"}
                          className="h-6 cursor-pointer px-2 text-[10px]"
                          onClick={() =>
                            handleWidgetDesignChange({
                              useCustomCode: !formState.widgetDesign.useCustomCode,
                            })
                          }
                        >
                          {formState.widgetDesign.useCustomCode ? "Custom Active" : "Enable Custom"}
                        </Button>
                      </div>
                      <Textarea
                        rows={3}
                        value={formState.widgetDesign.customBubbleHtml}
                        onChange={(e) =>
                          handleWidgetDesignChange({
                            useCustomCode: true,
                            customBubbleHtml: e.target.value,
                          })
                        }
                        placeholder='<button data-wa-action="open" class="wa-bot">...</button>'
                        className="font-mono text-[11px]"
                      />
                      <Label className="text-xs font-medium">
                        Custom Card HTML
                      </Label>
                      <Textarea
                        rows={3}
                        value={formState.widgetDesign.customHtml}
                        onChange={(e) =>
                          handleWidgetDesignChange({
                            useCustomCode: true,
                            customHtml: e.target.value,
                          })
                        }
                        placeholder='<div class="wa-card">...<button data-wa-action="chat">Chat Now</button></div>'
                        className="font-mono text-[11px]"
                      />
                      <Label className="text-xs font-medium">
                        Custom CSS (@keyframes, colors, layout)
                      </Label>
                      <Textarea
                        rows={3}
                        value={formState.widgetDesign.customCss}
                        onChange={(e) =>
                          handleWidgetDesignChange({
                            useCustomCode: true,
                            customCss: e.target.value,
                          })
                        }
                        placeholder="@keyframes bounce { ... }"
                        className="font-mono text-[11px]"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
        </form>
      ) : (
        <div className="space-y-6 p-4 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">WhatsApp Rotator Links</h2>
              <p className="text-sm text-muted-foreground">
                Create short <code className="text-xs">/wa/slug</code> links or
                embeddable WhatsApp chat widgets that route leads to your Company
                Inbox and rotate ownership across operators.
              </p>
            </div>
            <Button
              onClick={openCreateStudio}
              className="cursor-pointer gap-1.5"
            >
              <Plus className="size-4" />
              <span>New Rotator Link</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-foreground">
              <Sparkles className="size-4 shrink-0 text-primary" />
              <span>
                <strong>Talk-to-Design Studio:</strong> Open any rotator to
                preview your WhatsApp widget live while chatting or pasting a
                screenshot in the Right-Pane Co-Pilot.
              </span>
            </div>
            {onFocusCopilot && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 cursor-pointer gap-1.5 text-xs"
                onClick={onFocusCopilot}
              >
                <MessageSquare className="size-3.5" />
                <span>Ask Co-Pilot</span>
              </Button>
            )}
          </div>

          {links === undefined ? (
            <div className="flex items-center justify-center py-16">
              <Spinner className="size-6 text-primary" />
            </div>
          ) : links.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Link2 className="size-5" />
                </div>
                <div className="space-y-1">
                  <p className="font-medium">No rotator links yet</p>
                  <p className="text-sm text-muted-foreground">
                    Create your first WhatsApp rotator link to route clicks and
                    embed a live chat widget on your website.
                  </p>
                </div>
                <Button
                  onClick={openCreateStudio}
                  variant="outline"
                  className="mt-1 cursor-pointer gap-1.5"
                >
                  <Plus className="size-4" />
                  <span>Create Rotator Link</span>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {links.map((link) => {
                const activeCount = link.operators.filter(
                  (op) => op.active !== false,
                ).length;
                const isHighlighted = Boolean(
                  highlightLabel &&
                    link.name
                      .toLowerCase()
                      .includes(highlightLabel.toLowerCase()),
                );
                return (
                  <Card
                    key={link._id}
                    className={`flex min-w-0 flex-col justify-between ${
                      isHighlighted ? "ring-2 ring-primary bg-primary/5" : ""
                    }`}
                  >
                    <CardHeader className="min-w-0 pb-3">
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <CardTitle className="break-words text-base leading-snug">
                            {link.name}
                          </CardTitle>
                          <CardDescription className="flex min-w-0 items-center gap-1.5 font-mono text-xs">
                            <span className="truncate" title={`/wa/${link.slug}`}>
                              /wa/{link.slug}
                            </span>
                          </CardDescription>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {link.isDemo && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                            >
                              Demo
                            </Badge>
                          )}
                          <Badge
                            variant={
                              link.status === "active" ? "default" : "secondary"
                            }
                            className="shrink-0 capitalize"
                          >
                            {link.status}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline">
                          {MODE_LABELS[link.mode] ?? link.mode}
                        </Badge>
                        <span className="inline-flex items-center gap-1">
                          <Users className="size-3.5" />
                          {activeCount}/{link.operators.length} active
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MousePointerClick className="size-3.5" />
                          {link.clicks} clicks
                        </span>
                      </div>
                      {(link.companyPhone ||
                        (link.companyChannelId &&
                          channelPhoneMap.get(link.companyChannelId))) && (
                        <p className="truncate text-xs text-muted-foreground">
                          Inbox Line: +
                          {(link.companyChannelId &&
                            channelPhoneMap.get(link.companyChannelId)) ||
                            link.companyPhone}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="cursor-pointer gap-1.5"
                            onClick={() => void handleCopyUrl(link.slug)}
                          >
                            <Copy className="size-3.5" />
                            <span>Copy URL</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="cursor-pointer gap-1.5"
                            onClick={() => openEmbedDialog(link)}
                          >
                            <Code2 className="size-3.5" />
                            <span>Embed Code</span>
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            asChild
                            aria-label={`Open /wa/${link.slug}`}
                          >
                            <a
                              href={`/wa/${link.slug}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="size-4" />
                            </a>
                          </Button>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${link.name}`}
                            className="cursor-pointer"
                            onClick={() => openEditStudio(link)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          <ConfirmDeleteButton
                            itemName={link.name}
                            itemType="rotator link"
                            onConfirm={() => handleDelete(link._id)}
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Embed Code Dialog */}
      <Dialog
        open={Boolean(embedLink)}
        onOpenChange={(open) => {
          if (!open) setEmbedLink(null);
        }}
      >
        <DialogContent className="w-[95vw] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Embed WhatsApp Widget{embedLink ? ` — ${embedLink.name}` : ""}
            </DialogTitle>
            <DialogDescription>
              Paste this snippet into your website HTML. The widget auto-resizes
              cleanly and connects visitors to your Company WhatsApp Inbox.
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={embedTab}
            onValueChange={(v) => setEmbedTab(v as "floating" | "inline")}
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="floating" className="cursor-pointer">
                Floating Bubble
              </TabsTrigger>
              <TabsTrigger value="inline" className="cursor-pointer">
                Inline Card
              </TabsTrigger>
            </TabsList>

            <TabsContent value="floating" className="mt-3 space-y-2">
              <p className="text-xs text-muted-foreground">
                Fixed circular chat bubble in the{" "}
                {embedLink?.widgetDesign?.position === "bottom_left"
                  ? "bottom-left"
                  : "bottom-right"}{" "}
                corner that expands on click.
              </p>
              <Textarea
                readOnly
                value={activeEmbedSnippet}
                rows={11}
                className="font-mono text-xs"
              />
            </TabsContent>

            <TabsContent value="inline" className="mt-3 space-y-2">
              <p className="text-xs text-muted-foreground">
                Embeds the WhatsApp card directly inside a landing page section,
                pricing block, or contact page.
              </p>
              <Textarea
                readOnly
                value={activeEmbedSnippet}
                rows={10}
                className="font-mono text-xs"
              />
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEmbedLink(null)}
            >
              Close
            </Button>
            <Button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(activeEmbedSnippet).then(
                  () => toast.success("Embed code copied"),
                  () => toast.error("Could not copy embed code"),
                );
              }}
              className="cursor-pointer gap-1.5"
            >
              <Copy className="size-3.5" />
              <span>Copy Code</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
