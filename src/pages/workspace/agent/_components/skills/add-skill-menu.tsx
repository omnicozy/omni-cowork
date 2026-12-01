import { useRef } from "react";
import { ChevronDown, FilePlus2, Globe, PenLine, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { SKILL_LIMITS } from "@/convex/lib/skills.ts";
import {
  GOOGLE_DOCS_SALES_QUOTE_STARTER,
  MAX_SKILL_FILE_BYTES,
  parseSkillFile,
  type SkillDraft,
} from "../../_lib/skill-file.ts";

type Props = {
  count: number;
  onWrite: () => void;
  onUploaded: (draft: SkillDraft) => void;
};

export default function AddSkillMenu({ count, onWrite, onUploaded }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const full = count >= SKILL_LIMITS.maxSkills;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_SKILL_FILE_BYTES) {
      toast.error("That file is too large. Use a skill file under 100 KB.");
      return;
    }
    const text = await file.text();
    if (!text.trim()) {
      toast.error("That file is empty.");
      return;
    }
    onUploaded(parseSkillFile(file.name, text));
  };

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        className="hidden"
        onChange={handleFile}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="secondary" disabled={full} title={full ? "Skill limit reached" : undefined}>
            <Plus className="size-4" /> Add skill <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="cursor-pointer" onSelect={onWrite}>
            <PenLine className="size-4" /> Write a skill
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer" onSelect={() => fileInput.current?.click()}>
            <FilePlus2 className="size-4" /> Upload a skill file
          </DropdownMenuItem>
          <DropdownMenuItem
            className="cursor-pointer"
            onSelect={() => onUploaded(GOOGLE_DOCS_SALES_QUOTE_STARTER)}
          >
            <Globe className="size-4" /> Google Docs Sales Quote (starter)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
