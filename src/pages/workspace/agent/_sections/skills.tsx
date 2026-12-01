import { useState } from "react";
import { GraduationCap } from "lucide-react";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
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
import { SKILL_LIMITS } from "@/convex/lib/skills.ts";
import type { AgentSkill } from "@/convex/schema/agents.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import type { SkillDraft } from "../_lib/skill-file.ts";
import AddSkillMenu from "../_components/skills/add-skill-menu.tsx";
import SkillDialog from "../_components/skills/skill-dialog.tsx";
import SkillRow from "../_components/skills/skill-row.tsx";

const BLANK: SkillDraft = { name: "", description: "", instructions: "" };

/** Which skill the dialog is working on: a new one (id null) or an existing one. */
type Editing = { id: string | null; initial: SkillDraft };

export default function SkillsSection() {
  const { draft, setField } = useAgentDraft();
  const skills = draft.skills ?? [];
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<AgentSkill | null>(null);

  const update = (next: AgentSkill[]) => setField("skills", next);

  const submit = (values: SkillDraft) => {
    if (!editing) return;
    update(
      editing.id === null
        ? [...skills, { ...values, id: crypto.randomUUID(), enabled: true }]
        : skills.map((s) => (s.id === editing.id ? { ...s, ...values } : s)),
    );
    setEditing(null);
  };

  const addMenu = (
    <AddSkillMenu
      count={skills.length}
      onWrite={() => setEditing({ id: null, initial: BLANK })}
      onUploaded={(initial) => setEditing({ id: null, initial })}
    />
  );

  return (
    <div className="space-y-4">
      {skills.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GraduationCap />
            </EmptyMedia>
            <EmptyTitle>No skills yet</EmptyTitle>
            <EmptyDescription>
              Teach this agent a repeatable method. It reads a skill only when a request calls for it.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addMenu}</EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {skills.length} / {SKILL_LIMITS.maxSkills} skills
            </p>
            {addMenu}
          </div>
          <ul className="space-y-2">
            {skills.map((s) => (
              <SkillRow
                key={s.id}
                skill={s}
                onToggle={(enabled) => update(skills.map((x) => (x.id === s.id ? { ...x, enabled } : x)))}
                onEdit={() =>
                  setEditing({
                    id: s.id,
                    initial: {
                      name: s.name,
                      description: s.description,
                      instructions: s.instructions,
                      appUrl: s.appUrl ?? "",
                    },
                  })
                }
                onDelete={() => setDeleting(s)}
              />
            ))}
          </ul>
        </>
      )}
      <p className="pb-2 text-center text-xs text-muted-foreground">
        Try it in Test chat on the right. Changes apply before you save.
      </p>

      <SkillDialog
        open={editing !== null}
        title={editing?.id ? "Edit skill" : "New skill"}
        initial={editing?.initial ?? BLANK}
        takenNames={skills.filter((s) => s.id !== editing?.id).map((s) => s.name)}
        onSubmit={submit}
        onClose={() => setEditing(null)}
      />

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The agent will stop using this skill once you save.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) update(skills.filter((s) => s.id !== deleting.id));
                setDeleting(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
