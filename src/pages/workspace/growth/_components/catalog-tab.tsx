import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Copy, ExternalLink, Package, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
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
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function CatalogTab({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const items = useQuery(api.crm.listCatalogItems, { workspaceId });
  const saveCatalogItem = useMutation(api.crm.saveCatalogItem);
  const deleteCatalogItem = useMutation(api.crm.deleteCatalogItem);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Doc<"crmCatalogItems"> | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("IDR");
  const [depositPercent, setDepositPercent] = useState("50");
  const [description, setDescription] = useState("");
  const [brochureUrl, setBrochureUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setCategory("");
    setPrice("");
    setCurrency("IDR");
    setDepositPercent("50");
    setDescription("");
    setBrochureUrl("");
    setDialogOpen(true);
  };

  const openEdit = (item: Doc<"crmCatalogItems">) => {
    setEditing(item);
    setName(item.name);
    setCategory(item.category ?? "");
    setPrice(String(item.price));
    setCurrency(item.currency);
    setDepositPercent(
      item.depositPercent !== undefined ? String(item.depositPercent) : "",
    );
    setDescription(item.description ?? "");
    setBrochureUrl(item.brochureUrl ?? "");
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await saveCatalogItem({
        workspaceId,
        itemId: editing?._id,
        name: name.trim(),
        category: category.trim() || undefined,
        price: Number(price) || 0,
        currency: currency.trim() || "IDR",
        depositPercent: depositPercent.trim()
          ? Number(depositPercent)
          : undefined,
        description: description.trim() || undefined,
        brochureUrl: brochureUrl.trim() || undefined,
      });
      toast.success(editing ? "Catalog item updated" : "Catalog item added");
      setDialogOpen(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save catalog item"));
    } finally {
      setSaving(false);
    }
  };

  const copyWhatsAppPitch = async (item: Doc<"crmCatalogItems">) => {
    const dp =
      item.depositPercent && item.depositPercent > 0
        ? `\nDP / Deposit (${item.depositPercent}%): ${item.currency} ${Math.round((item.price * item.depositPercent) / 100).toLocaleString()}`
        : "";
    const brochure = item.brochureUrl ? `\nBrochure: ${item.brochureUrl}` : "";
    const text = `*${item.name}*${item.category ? ` (${item.category})` : ""}\nPrice: ${item.currency} ${item.price.toLocaleString()}${dp}${item.description ? `\n${item.description}` : ""}${brochure}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied WhatsApp pitch to clipboard");
    } catch {
      toast.error("Could not copy pitch");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">
            Products, Packages &amp; Property Catalog
          </h2>
          <p className="text-xs text-muted-foreground">
            Store pricing, deposit terms, and brochure links for 1-click WhatsApp quoting.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={openCreate}
          className="cursor-pointer gap-1.5"
        >
          <Plus className="size-3.5" />
          <span>Add Item</span>
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {items === undefined ? (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-6" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-center text-muted-foreground">
            <Package className="size-8 opacity-40" />
            <p className="text-sm font-medium text-foreground">
              No catalog items yet
            </p>
            <p className="max-w-xs text-xs">
              Add your clinic treatments, custom furniture models, agency retainers, or property units for fast WhatsApp quotes.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => {
              const dpAmount =
                item.depositPercent && item.depositPercent > 0
                  ? Math.round((item.price * item.depositPercent) / 100)
                  : null;
              return (
                <Card key={item._id} className="flex flex-col justify-between">
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <CardTitle className="truncate text-base">
                          {item.name}
                        </CardTitle>
                        {item.category && (
                          <CardDescription className="text-xs">
                            {item.category}
                          </CardDescription>
                        )}
                      </div>
                      <Badge variant="secondary" className="max-w-full shrink-0 truncate text-xs tabular-nums">
                        {item.currency} {item.price.toLocaleString()}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    {dpAmount !== null && (
                      <p className="font-medium text-emerald-600 dark:text-emerald-400">
                        {item.depositPercent}% Deposit: {item.currency}{" "}
                        {dpAmount.toLocaleString()}
                      </p>
                    )}
                    {item.description && (
                      <p className="line-clamp-2 text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-2">
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void copyWhatsAppPitch(item)}
                          className="h-7 cursor-pointer gap-1 px-2 text-xs"
                        >
                          <Copy className="size-3" />
                          <span>Copy Pitch</span>
                        </Button>
                        {item.brochureUrl && (
                          <Button
                            asChild
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                          >
                            <a
                              href={item.brochureUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="mr-1 size-3" />
                              Brochure
                            </a>
                          </Button>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${item.name}`}
                          onClick={() => openEdit(item)}
                          className="size-7 cursor-pointer"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <ConfirmDeleteButton
                          itemType="catalog item"
                          itemName={item.name}
                          size="icon"
                          className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                          onConfirm={() =>
                            deleteCatalogItem({ workspaceId, itemId: item._id })
                          }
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit Catalog Item" : "New Catalog Item"}
            </DialogTitle>
            <DialogDescription>
              Add a product, treatment, retainer package, or property unit.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="cat-name">Item Name</Label>
              <Input
                id="cat-name"
                required
                placeholder="e.g. Solid Teak Dining Table 200cm"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="cat-category">Category</Label>
                <Input
                  id="cat-category"
                  placeholder="e.g. Furniture / Cluster"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cat-currency">Currency</Label>
                <Input
                  id="cat-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="cat-price">Price</Label>
                <Input
                  id="cat-price"
                  type="number"
                  min={0}
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cat-dp">Deposit / DP %</Label>
                <Input
                  id="cat-dp"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="50"
                  value={depositPercent}
                  onChange={(e) => setDepositPercent(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-brochure">Brochure / Spec URL (optional)</Label>
              <Input
                id="cat-brochure"
                type="url"
                placeholder="https://..."
                value={brochureUrl}
                onChange={(e) => setBrochureUrl(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-desc">Description</Label>
              <Textarea
                id="cat-desc"
                rows={3}
                placeholder="Key specs, lead time, or inclusions..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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
              <Button type="submit" disabled={saving || !name.trim()}>
                {saving ? "Saving..." : editing ? "Save Changes" : "Add Item"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
