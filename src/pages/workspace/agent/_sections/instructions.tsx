import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  insertIntoMarkdownBlocks,
  type MarkdownBlockSelection,
} from "@/lib/center-pane-insert.ts";
import { cn } from "@/lib/utils.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";
import { CONFIG_UI_LIMITS } from "../_lib/limits.ts";
import { joinBlocks, newBlockId, parseBlocks, type InstructionBlock as Block } from "../_lib/instruction-blocks.ts";
import InstructionBlock from "../_components/instructions/instruction-block.tsx";

const LIMIT = CONFIG_UI_LIMITS.instructions;

export default function InstructionsSection() {
  const { agent, draft, setField } = useAgentDraft();
  const bridge = useOptionalWorkspaceEditorBridge();
  const isCos = agent.systemRole === "chief_of_staff";
  const isGrowthAssistant = agent.systemRole === "marketing_strategist";
  const [blocks, setBlocks] = useState<Block[]>(() => parseBlocks(draft.instructions));
  // The text the blocks currently represent; when the draft changes elsewhere (restore, auto-improve), re-split it.
  const [synced, setSynced] = useState(draft.instructions);
  const [editingId, setEditingId] = useState<string | null>(null);
  const activeSelRef = useRef<MarkdownBlockSelection | null>(null);
  const lastCommittedRef = useRef(draft.instructions);

  if (draft.instructions !== synced) {
    setSynced(draft.instructions);
    setBlocks(parseBlocks(draft.instructions));
    setEditingId(null);
  }

  const commit = (next: Block[]) => {
    const joined = joinBlocks(next);
    lastCommittedRef.current = joined;
    setBlocks(next);
    setSynced(joined);
    setField("instructions", joined);
  };

  const blocksRef = useRef(blocks);
  const commitRef = useRef(commit);

  useEffect(() => {
    blocksRef.current = blocks;
    commitRef.current = commit;
  });

  useEffect(() => {
    if (draft.instructions !== lastCommittedRef.current) {
      lastCommittedRef.current = draft.instructions;
      activeSelRef.current = null;
    }
  }, [draft.instructions]);

  // Clicking empty space outside instruction blocks clears active editing & selection,
  // while preserving them when clicking into the right-pane chat or quote overlay.
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest("[data-instruction-block]") ||
        target.closest("[data-right-pane]") ||
        target.closest("[data-chat-composer]") ||
        target.closest("[data-quote-overlay]") ||
        target.closest("[role='dialog']") ||
        target.closest("[role='alertdialog']")
      ) {
        return;
      }
      setEditingId(null);
      activeSelRef.current = null;
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  // Register as active center-pane target for direct AI pushes.
  useEffect(() => {
    if (!bridge) return;
    return bridge.registerCenterPane({
      id: `agent-instructions-${agent._id}`,
      label: "Instructions",
      applyPush: (payload) => {
        const prevBlocks = blocksRef.current;
        const nextBlocks = insertIntoMarkdownBlocks(
          prevBlocks,
          activeSelRef.current,
          payload.markdown,
          newBlockId,
        );
        const joinedLength = joinBlocks(nextBlocks).length;
        if (joinedLength > LIMIT) {
          throw new Error(
            `Instructions exceed the ${LIMIT.toLocaleString()} character limit (${joinedLength.toLocaleString()} chars).`,
          );
        }
        commitRef.current(nextBlocks);
        return () => {
          commitRef.current(prevBlocks);
        };
      },
    });
  }, [bridge, agent._id]);

  const length = joinBlocks(blocks).length;
  const update = (id: string, text: string) => commit(blocks.map((b) => (b.id === id ? { ...b, text } : b)));
  const remove = (id: string) => commit(blocks.filter((b) => b.id !== id));
  const move = (index: number, dir: -1 | 1) => {
    const next = [...blocks];
    [next[index], next[index + dir]] = [next[index + dir], next[index]];
    commit(next);
  };
  const add = () => {
    const block = { id: newBlockId(), text: "" };
    setBlocks([...blocks, block]);
    setEditingId(block.id);
  };

  return (
    <div className="space-y-4">
      {isCos && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Built-in Chief of Staff:</span> Core OMNI-COWORK knowledge is protected automatically so your Chief of Staff always stays reliable. You can add personal preferences below.
        </div>
      )}
      {isGrowthAssistant && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Built-in Growth Assistant:</span> Core growth methodology and Marketing &amp; Sales &amp; Operations knowledge is protected automatically so your Growth Assistant always stays reliable. You can add personal preferences below.
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Each block is a section. Click a block to edit it; markdown supports headings, bold and lists.
      </p>

      <div className="space-y-3" data-quote-source="Instructions">
        {blocks.map((block, i) => (
          <InstructionBlock
            key={block.id}
            text={block.text}
            editing={editingId === block.id}
            // Leaves room for the other blocks so the total never passes the limit.
            maxLength={LIMIT - (length - block.text.length)}
            isFirst={i === 0}
            isLast={i === blocks.length - 1}
            onChange={(text) => update(block.id, text)}
            onToggleEdit={() => {
              const nextId = editingId === block.id ? null : block.id;
              setEditingId(nextId);
              if (!nextId) activeSelRef.current = null;
            }}
            onSelectionChange={(start, end) => {
              activeSelRef.current = { blockId: block.id, start, end };
            }}
            onMove={(dir) => move(i, dir)}
            onDelete={() => remove(block.id)}
          />
        ))}
        <Button type="button" variant="secondary" className="w-full cursor-pointer" onClick={add}>
          <Plus className="size-4" /> Add block
        </Button>
      </div>

      <div className="flex items-center justify-between border-t pt-3 text-sm text-muted-foreground">
        <span>{blocks.length} {blocks.length === 1 ? "block" : "blocks"}</span>
        <span className={cn("tabular-nums", length >= LIMIT && "text-destructive")}>
          {length.toLocaleString()} / {LIMIT.toLocaleString()} characters
        </span>
      </div>
    </div>
  );
}
