import { useState } from "react";
import { Plus, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import type { MockTrigger, TriggerDef } from "../_lib/trigger-catalog.ts";
import TriggerCatalogDialog from "../_components/triggers/trigger-catalog-dialog.tsx";
import TriggerFormDialog from "../_components/triggers/trigger-form-dialog.tsx";
import TriggerRow from "../_components/triggers/trigger-row.tsx";

type Step = { name: "closed" } | { name: "catalog" } | { name: "form"; def: TriggerDef };

/** UI only: triggers are kept in local state and do not run anything yet. */
export default function TriggersSection() {
  const [triggers, setTriggers] = useState<MockTrigger[]>([]);
  const [step, setStep] = useState<Step>({ name: "closed" });

  const pick = (def: TriggerDef) => {
    if (def.kind === "app") {
      toast.info(`${def.name} triggers are coming soon.`);
      return;
    }
    setStep({ name: "form", def });
  };

  const create = (values: Omit<MockTrigger, "id" | "enabled">) => {
    setTriggers((prev) => [...prev, { ...values, id: crypto.randomUUID(), enabled: true }]);
    setStep({ name: "closed" });
    toast.success("Trigger created. It will start running once triggers are connected.");
  };

  const addButton = (
    <Button size="sm" onClick={() => setStep({ name: "catalog" })} className="cursor-pointer">
      <Plus className="size-4" /> Create trigger
    </Button>
  );

  return (
    <div className="space-y-4">
      {triggers.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Zap />
            </EmptyMedia>
            <EmptyTitle>No triggers yet</EmptyTitle>
            <EmptyDescription>Run this agent on a schedule or when an event happens.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addButton}</EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex justify-end">{addButton}</div>
          <ul className="space-y-2">
            {triggers.map((t) => (
              <TriggerRow
                key={t.id}
                trigger={t}
                onToggle={(enabled) => setTriggers((prev) => prev.map((x) => (x.id === t.id ? { ...x, enabled } : x)))}
                onDelete={() => setTriggers((prev) => prev.filter((x) => x.id !== t.id))}
              />
            ))}
          </ul>
        </>
      )}
      <p className="pb-2 text-center text-xs text-muted-foreground">
        Preview only. Triggers are not saved and do not run yet.
      </p>

      <TriggerCatalogDialog open={step.name === "catalog"} onPick={pick} onClose={() => setStep({ name: "closed" })} />
      <TriggerFormDialog
        def={step.name === "form" ? step.def : null}
        onBack={() => setStep({ name: "catalog" })}
        onClose={() => setStep({ name: "closed" })}
        onCreate={create}
      />
    </div>
  );
}
