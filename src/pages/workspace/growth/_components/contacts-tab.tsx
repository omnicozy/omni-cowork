import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Download,
  GitMerge,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Tag,
  Upload,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type ContactFormState = {
  name: string;
  phone: string;
  email: string;
  company: string;
  pipelineId: string;
  stageId: string;
  dealValue: string;
  tags: string;
  assignedTo: string;
  notes: string;
};

export default function ContactsTab({
  workspaceId,
  onOpenChat,
  highlightContactId,
  copilotSearch,
}: {
  workspaceId: Id<"workspaces">;
  onOpenChat: (contactId: Id<"crmContacts">) => void;
  highlightContactId?: string | null;
  copilotSearch?: { id: string; query: string } | null;
}) {
  const [search, setSearch] = useState("");
  const lastSearchIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!copilotSearch || lastSearchIdRef.current === copilotSearch.id) return;
    lastSearchIdRef.current = copilotSearch.id;
    setSearch(copilotSearch.query);
  }, [copilotSearch]);
  const contacts = useQuery(api.crm.listContacts, {
    workspaceId,
    search: search.trim() || undefined,
  });
  const pipelines = useQuery(api.crm.listPipelines, { workspaceId });
  const membersData = useQuery(api.members.list, { workspaceId });

  const createContact = useMutation(api.crm.createContact);
  const updateContact = useMutation(api.crm.updateContact);
  const deleteContact = useMutation(api.crm.deleteContact);
  const bulkImportContacts = useMutation(api.crm.bulkImportContacts);
  const bulkUpdateContacts = useMutation(api.crm.bulkUpdateContacts);
  const mergeContacts = useMutation(api.crm.mergeContacts);

  const [stageFilter, setStageFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [ownerFilter, setOwnerFilter] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<Id<"crmContacts">>>(new Set());
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState("");
  const [importing, setImporting] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingContact, setEditingContact] =
    useState<Doc<"crmContacts"> | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ContactFormState>({
    name: "",
    phone: "",
    email: "",
    company: "",
    pipelineId: "",
    stageId: "",
    dealValue: "",
    tags: "",
    assignedTo: "unassigned",
    notes: "",
  });

  const defaultPipeline = useMemo(
    () => pipelines?.find((p) => p.isDefault) ?? pipelines?.[0] ?? null,
    [pipelines],
  );

  const pipelineMap = useMemo(() => {
    const map = new Map<Id<"crmPipelines">, NonNullable<typeof pipelines>[number]>();
    for (const p of pipelines ?? []) {
      map.set(p._id, p);
    }
    return map;
  }, [pipelines]);

  const memberNameMap = useMemo(() => {
    const map = new Map<Id<"users">, string>();
    for (const m of membersData?.members ?? []) {
      map.set(m.userId, m.name || m.email || "Member");
    }
    return map;
  }, [membersData]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const c of contacts ?? []) {
      for (const t of c.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [contacts]);

  const allStages = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of pipelines ?? []) {
      for (const s of p.stages) {
        if (!map.has(s.id)) map.set(s.id, s.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [pipelines]);

  const filteredContacts = useMemo(() => {
    return (contacts ?? []).filter((c) => {
      if (stageFilter !== "all" && c.stageId !== stageFilter) return false;
      if (tagFilter !== "all" && !c.tags.includes(tagFilter)) return false;
      if (ownerFilter === "unassigned" && c.assignedTo) return false;
      if (
        ownerFilter !== "all" &&
        ownerFilter !== "unassigned" &&
        c.assignedTo !== ownerFilter
      ) {
        return false;
      }
      return true;
    });
  }, [contacts, stageFilter, tagFilter, ownerFilter]);

  const toggleSelected = (id: Id<"crmContacts">) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportCsv = () => {
    const rows = filteredContacts;
    if (rows.length === 0) {
      toast.info("No contacts to export");
      return;
    }
    const esc = (val: string | undefined) => {
      const s = (val ?? "").replace(/"/g, '""');
      return `"${s}"`;
    };
    const header = ["Name", "Phone", "Email", "Company", "Stage", "Tags", "UTM Source", "UTM Medium", "UTM Campaign", "Notes"];
    const lines = [
      header.join(","),
      ...rows.map((c) =>
        [
          esc(c.name),
          esc(c.phone ? `+${c.phone}` : ""),
          esc(c.email),
          esc(c.company),
          esc(c.stageId),
          esc(c.tags.join("; ")),
          esc(c.utmSource),
          esc(c.utmMedium),
          esc(c.utmCampaign),
          esc(c.notes),
        ].join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `contacts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} contacts`);
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawLines = importCsvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) return;

    const parseLine = (line: string) =>
      line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));

    const first = parseLine(rawLines[0]!).map((h) => h.toLowerCase());
    const hasHeader = first.some((h) => h === "name" || h === "phone" || h === "email");
    const dataLines = hasHeader ? rawLines.slice(1) : rawLines;

    const idxName = hasHeader ? Math.max(0, first.indexOf("name")) : 0;
    const idxPhone = hasHeader ? first.indexOf("phone") : 1;
    const idxEmail = hasHeader ? first.indexOf("email") : 2;
    const idxCompany = hasHeader ? first.indexOf("company") : 3;
    const idxTags = hasHeader ? first.indexOf("tags") : 4;

    const rows = dataLines.map((line) => {
      const cols = parseLine(line);
      return {
        name: cols[idxName] ?? "",
        phone: idxPhone >= 0 ? cols[idxPhone] : undefined,
        email: idxEmail >= 0 ? cols[idxEmail] : undefined,
        company: idxCompany >= 0 ? cols[idxCompany] : undefined,
        tags:
          idxTags >= 0 && cols[idxTags]
            ? cols[idxTags]!.split(";").map((t) => t.trim()).filter(Boolean)
            : [],
      };
    });

    setImporting(true);
    try {
      const res = await bulkImportContacts({ workspaceId, rows });
      toast.success(`Imported ${res.created} contacts (${res.skipped} skipped/duplicates)`);
      setImportCsvText("");
      setImportOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not import contacts"));
    } finally {
      setImporting(false);
    }
  };

  const formStages = useMemo(() => {
    const p =
      (form.pipelineId
        ? pipelineMap.get(form.pipelineId as Id<"crmPipelines">)
        : defaultPipeline) ?? defaultPipeline;
    return (p?.stages ?? []).slice().sort((a, b) => a.order - b.order);
  }, [form.pipelineId, pipelineMap, defaultPipeline]);

  const openCreateDialog = () => {
    const p = defaultPipeline;
    setEditingContact(null);
    setForm({
      name: "",
      phone: "",
      email: "",
      company: "",
      pipelineId: p?._id ?? "",
      stageId: p?.stages[0]?.id ?? "new_lead",
      dealValue: "",
      tags: "",
      assignedTo: "unassigned",
      notes: "",
    });
    setDialogOpen(true);
  };

  const openEditDialog = (contact: Doc<"crmContacts">) => {
    setEditingContact(contact);
    setForm({
      name: contact.name,
      phone: contact.phone ?? "",
      email: contact.email ?? "",
      company: contact.company ?? "",
      pipelineId: contact.pipelineId,
      stageId: contact.stageId,
      dealValue:
        contact.dealValue !== undefined ? String(contact.dealValue) : "",
      tags: contact.tags.join(", "),
      assignedTo: contact.assignedTo ?? "unassigned",
      notes: contact.notes ?? "",
    });
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const parsedValue = form.dealValue.trim()
        ? Number(form.dealValue)
        : undefined;
      const tags = form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const assignedTo =
        form.assignedTo !== "unassigned"
          ? (form.assignedTo as Id<"users">)
          : undefined;

      if (editingContact) {
        await updateContact({
          contactId: editingContact._id,
          workspaceId,
          name: form.name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          company: form.company.trim(),
          pipelineId: form.pipelineId
            ? (form.pipelineId as Id<"crmPipelines">)
            : undefined,
          stageId: form.stageId || undefined,
          dealValue:
            parsedValue !== undefined && Number.isFinite(parsedValue)
              ? parsedValue
              : undefined,
          tags,
          assignedTo,
          notes: form.notes.trim(),
        });
        toast.success("Contact updated");
      } else {
        await createContact({
          workspaceId,
          name: form.name.trim(),
          phone: form.phone.trim() || undefined,
          email: form.email.trim() || undefined,
          company: form.company.trim() || undefined,
          pipelineId: form.pipelineId
            ? (form.pipelineId as Id<"crmPipelines">)
            : undefined,
          stageId: form.stageId || undefined,
          dealValue:
            parsedValue !== undefined && Number.isFinite(parsedValue)
              ? parsedValue
              : undefined,
          tags,
          assignedTo,
          notes: form.notes.trim() || undefined,
          source: "manual",
        });
        toast.success("Contact created");
      }
      setDialogOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save contact"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, or tag..."
              className="pl-8"
            />
          </div>
          <Select value={stageFilter} onValueChange={setStageFilter}>
            <SelectTrigger className="h-9 w-36 text-xs">
              <SelectValue placeholder="All stages" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Stages</SelectItem>
              {allStages.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={tagFilter} onValueChange={setTagFilter}>
            <SelectTrigger className="h-9 w-32 text-xs">
              <SelectValue placeholder="All tags" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Tags</SelectItem>
              {allTags.map((t) => (
                <SelectItem key={t} value={t}>
                  #{t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={ownerFilter} onValueChange={setOwnerFilter}>
            <SelectTrigger className="h-9 w-36 text-xs">
              <SelectValue placeholder="All owners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Owners</SelectItem>
              <SelectItem value="unassigned">Unassigned</SelectItem>
              {(membersData?.members ?? []).map((m) => (
                <SelectItem key={m.userId} value={m.userId}>
                  {m.name || m.email || "Member"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {contacts && (
            <span className="text-xs text-muted-foreground">
              {filteredContacts.length} {filteredContacts.length === 1 ? "contact" : "contacts"}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setImportOpen(true)}
            className="cursor-pointer gap-1.5 text-xs"
          >
            <Upload className="size-3.5" />
            <span>Import CSV</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            className="cursor-pointer gap-1.5 text-xs"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={openCreateDialog}
            className="cursor-pointer gap-1.5"
          >
            <Plus className="size-3.5" />
            <span>New Contact</span>
          </Button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-primary/5 px-4 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span>{selectedIds.size} selected</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <Input
                value={bulkTagInput}
                onChange={(e) => setBulkTagInput(e.target.value)}
                placeholder="Tag name..."
                className="h-7 w-28 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!bulkTagInput.trim()}
                className="h-7 cursor-pointer gap-1 px-2 text-xs"
                onClick={async () => {
                  await bulkUpdateContacts({
                    workspaceId,
                    contactIds: Array.from(selectedIds),
                    action: "add_tag",
                    tag: bulkTagInput.trim(),
                  });
                  toast.success(`Tagged ${selectedIds.size} contacts`);
                  setBulkTagInput("");
                }}
              >
                <Tag className="size-3" /> Add Tag
              </Button>
            </div>
            <Select
              onValueChange={async (stageId) => {
                await bulkUpdateContacts({
                  workspaceId,
                  contactIds: Array.from(selectedIds),
                  action: "move_stage",
                  stageId,
                });
                toast.success(`Moved ${selectedIds.size} contacts`);
              }}
            >
              <SelectTrigger className="h-7 w-32 text-xs">
                <SelectValue placeholder="Move stage..." />
              </SelectTrigger>
              <SelectContent>
                {allStages.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedIds.size >= 2 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 cursor-pointer gap-1 px-2 text-xs"
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  await mergeContacts({
                    workspaceId,
                    primaryId: ids[0]!,
                    secondaryIds: ids.slice(1),
                  });
                  toast.success(`Merged ${ids.length} contacts`);
                  setSelectedIds(new Set());
                }}
              >
                <GitMerge className="size-3" /> Merge ({selectedIds.size})
              </Button>
            )}
            <ConfirmDeleteButton
              itemType="selected contacts"
              itemName={`${selectedIds.size} contacts`}
              size="sm"
              className="h-7 cursor-pointer text-xs"
              onConfirm={async () => {
                await bulkUpdateContacts({
                  workspaceId,
                  contactIds: Array.from(selectedIds),
                  action: "delete",
                });
                toast.success(`Deleted ${selectedIds.size} contacts`);
                setSelectedIds(new Set());
              }}
            />
          </div>
        </div>
      )}

      {/* Directory Table */}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {contacts === undefined ? (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-6" />
          </div>
        ) : filteredContacts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-center text-muted-foreground">
            <Users className="size-8 opacity-40" />
            <p className="text-sm font-medium text-foreground">
              {search.trim() || stageFilter !== "all" || tagFilter !== "all" || ownerFilter !== "all"
                ? "No matching contacts"
                : "No contacts yet"}
            </p>
            <p className="max-w-xs text-xs">
              Add a contact manually, import a CSV, or connect WhatsApp so inbound leads are
              captured automatically.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all contacts"
                      checked={
                        filteredContacts.length > 0 &&
                        filteredContacts.every((c) => selectedIds.has(c._id))
                      }
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setSelectedIds(new Set(filteredContacts.map((c) => c._id)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                    />
                  </TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Phone / Email</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Tags</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredContacts.map((contact) => {
                  const pipeline = pipelineMap.get(contact.pipelineId);
                  const stage = pipeline?.stages.find(
                    (s) => s.id === contact.stageId,
                  );
                  const ownerName =
                    (contact.assignedTo
                      ? memberNameMap.get(contact.assignedTo)
                      : undefined) ?? contact.assignedOperatorName;

                  const isHighlighted = highlightContactId === contact._id;
                  return (
                    <TableRow
                      key={contact._id}
                      className={isHighlighted ? "bg-primary/10 ring-1 ring-inset ring-primary/50" : undefined}
                    >
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${contact.name}`}
                          checked={selectedIds.has(contact._id)}
                          onCheckedChange={() => toggleSelected(contact._id)}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">
                            {contact.name}
                          </span>
                          {contact.isDemo && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-700 dark:text-amber-300"
                            >
                              Demo
                            </Badge>
                          )}
                          {contact.optedOut && (
                            <Badge
                              variant="outline"
                              className="border-red-500/40 bg-red-500/10 px-1.5 py-0 text-[10px] text-red-600 dark:text-red-400"
                              title={contact.optOutReason ?? "Opted out"}
                            >
                              Opted Out
                            </Badge>
                          )}
                        </div>
                        {contact.company && (
                          <div className="text-xs text-muted-foreground">
                            {contact.company}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {contact.phone && <div>+{contact.phone}</div>}
                        {contact.email && <div>{contact.email}</div>}
                        {!contact.phone && !contact.email && "—"}
                      </TableCell>
                      <TableCell>
                        {stage ? (
                          <Badge variant="outline" className="gap-1.5 text-xs">
                            <span
                              className="size-2 rounded-full"
                              style={{ backgroundColor: stage.color }}
                            />
                            <span>{stage.name}</span>
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {contact.stageId}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {contact.tags.length === 0 ? (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          ) : (
                            contact.tags.map((tag) => (
                              <Badge
                                key={tag}
                                variant="secondary"
                                className="text-[11px]"
                              >
                                {tag}
                              </Badge>
                            ))
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {ownerName ? (
                          <span className="inline-flex items-center gap-1">
                            <User className="size-3" />
                            <span>{ownerName}</span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenChat(contact._id)}
                            className="h-7 cursor-pointer gap-1 px-2 text-xs"
                          >
                            <MessageSquare className="size-3" />
                            <span>Open in Chat</span>
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${contact.name}`}
                            onClick={() => openEditDialog(contact)}
                            className="size-7 cursor-pointer text-muted-foreground hover:text-foreground"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <ConfirmDeleteButton
                            itemType="contact"
                            itemName={contact.name}
                            size="icon"
                            className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                            onConfirm={() =>
                              deleteContact({
                                contactId: contact._id,
                                workspaceId,
                              })
                            }
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Create / Edit Contact Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingContact ? "Edit Contact" : "New Contact"}
            </DialogTitle>
            <DialogDescription>
              {editingContact
                ? "Update contact details, stage, and notes."
                : "Add a new contact to your Omni-Growth CRM directory."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Name *</Label>
              <Input
                id="contact-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Budi Santoso"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-phone">Phone / WhatsApp</Label>
                <Input
                  id="contact-phone"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="628123456789"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-company">Company</Label>
                <Input
                  id="contact-company"
                  value={form.company}
                  onChange={(e) =>
                    setForm({ ...form, company: e.target.value })
                  }
                  placeholder="PT Maju Jaya"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-email">Email</Label>
                <Input
                  id="contact-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="budi@company.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-value">Deal Value</Label>
                <Input
                  id="contact-value"
                  type="number"
                  min={0}
                  value={form.dealValue}
                  onChange={(e) =>
                    setForm({ ...form, dealValue: e.target.value })
                  }
                  placeholder="1500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Pipeline</Label>
                <Select
                  value={form.pipelineId}
                  onValueChange={(nextPipelineId) => {
                    const nextPipeline = pipelineMap.get(
                      nextPipelineId as Id<"crmPipelines">,
                    );
                    setForm({
                      ...form,
                      pipelineId: nextPipelineId,
                      stageId: nextPipeline?.stages[0]?.id ?? "new_lead",
                    });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(pipelines ?? []).map((p) => (
                      <SelectItem key={p._id} value={p._id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Stage</Label>
                <Select
                  value={form.stageId}
                  onValueChange={(stageId) => setForm({ ...form, stageId })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {formStages.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Owner</Label>
                <Select
                  value={form.assignedTo}
                  onValueChange={(assignedTo) =>
                    setForm({ ...form, assignedTo })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {(membersData?.members ?? []).map((m) => (
                      <SelectItem key={m.userId} value={m.userId}>
                        {m.name || m.email || "Member"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-tags">Tags (comma-separated)</Label>
                <Input
                  id="contact-tags"
                  value={form.tags}
                  onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  placeholder="vip, whatsapp"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-notes">Notes</Label>
              <Textarea
                id="contact-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Notes about this contact..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !form.name.trim()}>
                {saving
                  ? "Saving..."
                  : editingContact
                    ? "Save Changes"
                    : "Create Contact"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import CSV Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import Contacts (CSV)</DialogTitle>
            <DialogDescription>
              Paste CSV rows or upload a `.csv` file with columns: `name, phone, email, company, tags` (separate multiple tags with `;`).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleImportCsv} className="space-y-4">
            <Input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => setImportCsvText(txt));
              }}
            />
            <Textarea
              rows={7}
              value={importCsvText}
              onChange={(e) => setImportCsvText(e.target.value)}
              placeholder={"name,phone,email,company,tags\nBudi Santoso,08123456789,budi@example.com,KaryaWood,vip;teak"}
              className="font-mono text-xs"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={importing || !importCsvText.trim()}>
                {importing ? "Importing..." : "Import Contacts"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
