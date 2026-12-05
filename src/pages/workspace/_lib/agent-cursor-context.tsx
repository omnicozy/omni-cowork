import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation } from "convex/react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { UiActionPlan, UiActionStep } from "@/convex/schema/rooms.ts";
import {
  collectWorkspaceUiSnapshot,
  extractElementLabel,
  isElementInAllowedWorkspaceRegion,
  isSensitiveElement,
} from "./collect-ui-snapshot.ts";
import { useOptionalWorkspaceEditorBridge } from "./workspace-editor-bridge-core.ts";

export type StepProgressStatus = "pending" | "active" | "done" | "stopped" | "error";

export type PlanProgressState = {
  planId: string;
  status: "running" | "completed" | "stopped" | "error";
  stepStatuses: Record<string, StepProgressStatus>;
  completedSteps: number;
  error?: string;
};

export type CursorTargetRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type AgentCursorState = {
  visible: boolean;
  x: number;
  y: number;
  agentName: string;
  agentColor: string;
  thought: string;
  targetRect: CursorTargetRect | null;
};

export type RunPlanInput = {
  messageId: Id<"roomMessages">;
  workspaceId: Id<"workspaces">;
  plan: UiActionPlan;
  getPageContext?: () => string;
};

export type AgentCursorContextValue = {
  cursorState: AgentCursorState;
  activePlanProgress: Record<string, PlanProgressState>;
  isRunning: boolean;
  undonePlanIds: Record<string, boolean>;
  canUndo: (messageId: Id<"roomMessages">) => boolean;
  undoPlan: (messageId: Id<"roomMessages">) => Promise<boolean>;
  runPlan: (input: RunPlanInput) => Promise<void>;
  stopActivePlan: () => void;
};

type UndoStepRecord =
  | { kind: "dom_value"; targetId?: string; targetLabel: string; previousValue: string }
  | { kind: "dom_toggle"; targetId?: string; targetLabel: string };

type PlanUndoRecord = {
  planId: string;
  bridgeRestores: Array<() => void>;
  domSteps: UndoStepRecord[];
  previousPath: string | null;
};

const INITIAL_CURSOR_STATE: AgentCursorState = {
  visible: false,
  x: 0,
  y: 0,
  agentName: "Agent",
  agentColor: "vermilion",
  thought: "",
  targetRect: null,
};

const AgentCursorContext = createContext<AgentCursorContextValue | null>(null);

const SCROLL_PAUSE_MS = 120;
const GLIDE_PAUSE_MS = 280;
const POST_ACTION_PAUSE_MS = 150;
const INSPECT_SETTLE_PAUSE_MS = 350;
const ELEMENT_WAIT_POLL_MS = 100;
const ELEMENT_WAIT_TIMEOUT_MS = 3000;

class UiTargetSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UiTargetSecurityError";
  }
}

const TARGET_CANDIDATE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "textarea",
  "select",
  "summary",
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="combobox"]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[contenteditable="plaintext-only"]',
].join(", ");

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function normalizeLabel(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function isElementVisibleForInteraction(el: Element): boolean {
  if (el.closest('[data-right-pane], [data-omni-cursor-overlay], [aria-hidden="true"], [hidden], [inert]')) {
    return false;
  }
  const win = el.ownerDocument.defaultView;
  if (win) {
    let current: Element | null = el;
    while (current) {
      const style = win.getComputedStyle(current);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
        return false;
      }
      current = current.parentElement;
    }
  }
  return true;
}

function assertAllowedTargetElement(el: Element, labelHint: string): void {
  if (el.closest('[data-right-pane], [data-omni-cursor-overlay]')) {
    throw new UiTargetSecurityError(`Refused action on out-of-scope element "${labelHint}".`);
  }
  if (!isElementInAllowedWorkspaceRegion(el) || isSensitiveElement(el, extractElementLabel(el))) {
    throw new UiTargetSecurityError(`Refused action on protected or sensitive field "${labelHint}".`);
  }
}

function findTargetElement(step: UiActionStep): Element {
  const labelHint = step.targetLabel || step.targetId || "target element";

  if (step.targetId) {
    const byOmniId = document.querySelector(`[data-omni-ui-id="${CSS.escape(step.targetId)}"]`);
    if (byOmniId) {
      assertAllowedTargetElement(byOmniId, labelHint);
      if (isElementVisibleForInteraction(byOmniId)) {
        return byOmniId;
      }
    }

    const byDomId = document.getElementById(step.targetId);
    if (byDomId) {
      assertAllowedTargetElement(byDomId, labelHint);
      if (isElementVisibleForInteraction(byDomId)) {
        return byDomId;
      }
    }
  }

  const wanted = normalizeLabel(step.targetLabel);
  if (wanted) {
    const roots = Array.from(
      document.querySelectorAll('[data-sidebar="sidebar"], [data-omni-region="sidebar"], #workspace-main-stage'),
    );
    const seen = new Set<Element>();
    const candidates: Element[] = [];

    for (const root of roots) {
      if (root.closest('[data-right-pane], [data-omni-cursor-overlay]')) continue;
      for (const el of root.querySelectorAll(TARGET_CANDIDATE_SELECTOR)) {
        if (seen.has(el)) continue;
        seen.add(el);
        candidates.push(el);
      }
    }

    // Pass 1: exact label match inside allowed regions.
    for (const el of candidates) {
      if (!isElementVisibleForInteraction(el)) continue;
      const lbl = normalizeLabel(extractElementLabel(el));
      if (lbl && lbl === wanted) {
        assertAllowedTargetElement(el, labelHint);
        return el;
      }
    }

    // Pass 2: substring label match inside allowed regions.
    for (const el of candidates) {
      if (!isElementVisibleForInteraction(el)) continue;
      const lbl = normalizeLabel(extractElementLabel(el));
      if (lbl && (lbl.includes(wanted) || wanted.includes(lbl))) {
        assertAllowedTargetElement(el, labelHint);
        return el;
      }
    }
  }

  throw new Error(`Could not find "${labelHint}" on the current screen.`);
}

async function waitForTargetElement(
  step: UiActionStep,
  signal: AbortSignal,
  timeoutMs = ELEMENT_WAIT_TIMEOUT_MS,
): Promise<Element> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    try {
      return findTargetElement(step);
    } catch (error) {
      if (error instanceof UiTargetSecurityError || Date.now() >= deadline) {
        throw error;
      }
    }
    const remaining = deadline - Date.now();
    await abortableSleep(Math.min(ELEMENT_WAIT_POLL_MS, Math.max(1, remaining)), signal);
  }
}

function dispatchPointerAndClick(el: Element): void {
  if (el instanceof HTMLElement) {
    el.focus({ preventScroll: true });
  }
  const rect = el.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;
  const eventInit: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX,
    clientY,
    button: 0,
  };

  if (typeof PointerEvent !== "undefined") {
    el.dispatchEvent(new PointerEvent("pointerdown", { ...eventInit, pointerId: 1, pointerType: "mouse" }));
  }
  el.dispatchEvent(new MouseEvent("mousedown", eventInit));
  if (typeof PointerEvent !== "undefined") {
    el.dispatchEvent(new PointerEvent("pointerup", { ...eventInit, pointerId: 1, pointerType: "mouse" }));
  }
  el.dispatchEvent(new MouseEvent("mouseup", eventInit));

  if (el instanceof HTMLElement) {
    el.click();
  } else {
    el.dispatchEvent(new MouseEvent("click", eventInit));
  }
}

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  nextValue: string,
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function dispatchTypeAction(el: Element, value: string): void {
  if (el instanceof HTMLElement) {
    el.focus({ preventScroll: true });
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    setNativeControlValue(el, value);
    return;
  }

  if (el instanceof HTMLElement && el.isContentEditable) {
    el.textContent = value;
    if (typeof InputEvent !== "undefined") {
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: value,
        }),
      );
    } else {
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return;
  }

  throw new Error("Target element is not an editable text field.");
}

async function dispatchSelectAction(
  el: Element,
  desiredValue: string,
  signal: AbortSignal,
): Promise<void> {
  const wanted = desiredValue.trim();
  const wantedLower = wanted.toLowerCase();

  if (el instanceof HTMLSelectElement) {
    el.focus({ preventScroll: true });
    const options = Array.from(el.options);
    const match =
      options.find((opt) => opt.value === wanted) ??
      options.find((opt) => opt.value.toLowerCase() === wantedLower) ??
      options.find((opt) => normalizeLabel(opt.textContent ?? "") === wantedLower) ??
      options.find((opt) => normalizeLabel(opt.textContent ?? "").includes(wantedLower));
    if (!match) {
      throw new Error(`Option "${wanted}" not found in select control.`);
    }
    setNativeControlValue(el, match.value);
    return;
  }

  if (el.getAttribute("role") === "combobox" || el.hasAttribute("aria-haspopup")) {
    dispatchPointerAndClick(el);
    await abortableSleep(SCROLL_PAUSE_MS, signal);

    const options = Array.from(document.querySelectorAll('[role="option"]')).filter(
      (opt) => !opt.closest('[data-right-pane], [data-omni-cursor-overlay]'),
    );
    const match =
      options.find((opt) => normalizeLabel(opt.textContent ?? "") === wantedLower) ??
      options.find((opt) => normalizeLabel(opt.textContent ?? "").includes(wantedLower));

    if (!match) {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      throw new Error(`Option "${wanted}" not found in dropdown.`);
    }
    dispatchPointerAndClick(match);
    return;
  }

  dispatchPointerAndClick(el);
}

function normalizeWorkspaceNavigationTarget(
  rawPath: string,
  workspaceId: Id<"workspaces">,
): string {
  let path = rawPath.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new Error(`Invalid internal navigation path: "${rawPath}"`);
  }
  if (/^(?:javascript|data|vbscript|file|https?):/i.test(path)) {
    throw new Error(`Blocked non-internal navigation path: "${rawPath}"`);
  }

  const wsPrefix = `/w/${workspaceId}`;
  if (
    path === wsPrefix ||
    path.startsWith(`${wsPrefix}/`) ||
    path.startsWith(`${wsPrefix}?`) ||
    path.startsWith(`${wsPrefix}#`)
  ) {
    path = path.slice(wsPrefix.length) || "/";
  } else if (path.startsWith("/w/")) {
    throw new Error(`Cross-workspace navigation is not allowed: "${rawPath}"`);
  }

  return path === "/" ? wsPrefix : `${wsPrefix}${path.startsWith("/") ? path : `/${path}`}`;
}

function getMainStageCenterPoint(): { x: number; y: number } {
  const stage = document.getElementById("workspace-main-stage");
  if (stage) {
    const rect = stage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + Math.min(180, rect.height / 3),
      };
    }
  }
  return {
    x: typeof window !== "undefined" ? window.innerWidth / 2 : 320,
    y: typeof window !== "undefined" ? Math.min(200, window.innerHeight / 3) : 180,
  };
}

function scrollStageByDirection(directionValue: string | undefined): void {
  const stage = document.getElementById("workspace-main-stage") ?? document.documentElement;
  const scrollable =
    stage.querySelector<HTMLElement>("[data-scroll-container], .overflow-y-auto") ?? stage;
  const dir = (directionValue ?? "down").trim().toLowerCase();

  if (dir === "top") {
    scrollable.scrollTo({ top: 0, behavior: "smooth" });
  } else if (dir === "bottom") {
    scrollable.scrollTo({ top: scrollable.scrollHeight, behavior: "smooth" });
  } else if (dir === "up") {
    scrollable.scrollBy({ top: -360, behavior: "smooth" });
  } else {
    scrollable.scrollBy({ top: 360, behavior: "smooth" });
  }
}

export function AgentCursorProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const resolveUiActionPlan = useMutation(api.rooms.resolveUiActionPlan);
  const submitUiInspectionResult = useMutation(api.rooms.submitUiInspectionResult);
  const bridge = useOptionalWorkspaceEditorBridge();

  const [cursorState, setCursorState] = useState<AgentCursorState>(INITIAL_CURSOR_STATE);
  const [activePlanProgress, setActivePlanProgress] = useState<Record<string, PlanProgressState>>(
    {},
  );
  const [isRunning, setIsRunning] = useState(false);
  const [undoAvailableIds, setUndoAvailableIds] = useState<Record<string, boolean>>({});
  const [undonePlanIds, setUndonePlanIds] = useState<Record<string, boolean>>({});

  const startedPlanIdsRef = useRef<Set<string>>(new Set());
  const undoRecordsRef = useRef<Record<string, PlanUndoRecord>>({});
  const activeRunRef = useRef<{
    abortController: AbortController;
    messageId: Id<"roomMessages">;
    workspaceId: Id<"workspaces">;
    planId: string;
    completedSteps: number;
  } | null>(null);

  const stopActivePlan = useCallback(() => {
    const current = activeRunRef.current;
    activeRunRef.current = null;
    setIsRunning(false);
    setCursorState((prev) => ({
      ...prev,
      visible: false,
      targetRect: null,
    }));

    if (!current) return;
    current.abortController.abort();

    setActivePlanProgress((prev) => {
      const existing = prev[current.messageId];
      if (!existing) return prev;
      const nextStatuses: Record<string, StepProgressStatus> = {};
      for (const [stepId, status] of Object.entries(existing.stepStatuses)) {
        nextStatuses[stepId] = status === "done" ? "done" : "stopped";
      }
      return {
        ...prev,
        [current.messageId]: {
          ...existing,
          status: "stopped",
          stepStatuses: nextStatuses,
          completedSteps: current.completedSteps,
        },
      };
    });

    void resolveUiActionPlan({
      messageId: current.messageId,
      workspaceId: current.workspaceId,
      planId: current.planId,
      status: "stopped",
      completedSteps: current.completedSteps,
    }).catch(() => {});
  }, [resolveUiActionPlan]);

  useEffect(() => {
    return () => {
      activeRunRef.current?.abortController.abort();
      activeRunRef.current = null;
    };
  }, []);

  const runPlan = useCallback(
    async ({ messageId, workspaceId, plan, getPageContext }: RunPlanInput) => {
      if (startedPlanIdsRef.current.has(plan.id)) {
        return;
      }
      startedPlanIdsRef.current.add(plan.id);

      if (activeRunRef.current) {
        stopActivePlan();
      }

      const abortController = new AbortController();
      const { signal } = abortController;
      const agentName = plan.agentName?.trim() || "Agent";
      const agentColor = plan.agentColor?.trim() || "vermilion";

      const initialStepStatuses: Record<string, StepProgressStatus> = {};
      for (const step of plan.steps) {
        initialStepStatuses[step.id] = "pending";
      }

      activeRunRef.current = {
        abortController,
        messageId,
        workspaceId,
        planId: plan.id,
        completedSteps: 0,
      };
      setIsRunning(true);
      setActivePlanProgress((prev) => ({
        ...prev,
        [messageId]: {
          planId: plan.id,
          status: "running",
          stepStatuses: initialStepStatuses,
          completedSteps: 0,
        },
      }));

      const bridgeRestores = bridge?.captureUndoHandlers() ?? [];
      const initialPath =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : null;
      const domUndoSteps: UndoStepRecord[] = [];
      let didNavigate = false;

      let completedSteps = 0;

      try {
        for (const step of plan.steps) {
          if (signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }

          setActivePlanProgress((prev) => {
            const current = prev[messageId];
            if (!current) return prev;
            return {
              ...prev,
              [messageId]: {
                ...current,
                stepStatuses: {
                  ...current.stepStatuses,
                  [step.id]: "active",
                },
              },
            };
          });

          const thought = step.thought?.trim() || step.targetLabel;

          if (step.action === "navigate") {
            const targetPath = normalizeWorkspaceNavigationTarget(
              step.path ?? step.value ?? "/",
              workspaceId,
            );
            const pt = getMainStageCenterPoint();
            setCursorState({
              visible: true,
              x: pt.x,
              y: pt.y,
              agentName,
              agentColor,
              thought,
              targetRect: null,
            });
            await abortableSleep(GLIDE_PAUSE_MS, signal);
            didNavigate = true;
            navigate(targetPath);
            await abortableSleep(POST_ACTION_PAUSE_MS, signal);
          } else if (step.action === "scroll") {
            let targetEl: Element | null = null;
            if (step.targetId || step.targetLabel) {
              try {
                targetEl = step.targetId
                  ? await waitForTargetElement(step, signal, 1500)
                  : findTargetElement(step);
              } catch (err) {
                if (isAbortError(err)) throw err;
                targetEl = null;
              }
            }

            if (targetEl) {
              targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
              await abortableSleep(SCROLL_PAUSE_MS, signal);
              const rect = targetEl.getBoundingClientRect();
              setCursorState({
                visible: true,
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
                agentName,
                agentColor,
                thought,
                targetRect:
                  rect.width > 0 && rect.height > 0
                    ? {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                      }
                    : null,
              });
              await abortableSleep(GLIDE_PAUSE_MS, signal);
            } else {
              const pt = getMainStageCenterPoint();
              setCursorState({
                visible: true,
                x: pt.x,
                y: pt.y,
                agentName,
                agentColor,
                thought,
                targetRect: null,
              });
              await abortableSleep(GLIDE_PAUSE_MS, signal);
              scrollStageByDirection(step.value);
              await abortableSleep(POST_ACTION_PAUSE_MS, signal);
            }
          } else {
            const targetEl = await waitForTargetElement(step, signal);
            targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
            await abortableSleep(SCROLL_PAUSE_MS, signal);

            const rect = targetEl.getBoundingClientRect();
            const fallbackPt = getMainStageCenterPoint();
            const hasBox = rect.width > 0 && rect.height > 0;
            setCursorState({
              visible: true,
              x: hasBox ? rect.left + rect.width / 2 : fallbackPt.x,
              y: hasBox ? rect.top + rect.height / 2 : fallbackPt.y,
              agentName,
              agentColor,
              thought,
              targetRect: hasBox
                ? {
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                  }
                : null,
            });
            await abortableSleep(GLIDE_PAUSE_MS, signal);

            if (step.action === "toggle") {
              domUndoSteps.push({
                kind: "dom_toggle",
                targetId: targetEl.getAttribute("data-omni-ui-id") ?? step.targetId,
                targetLabel: step.targetLabel,
              });
              dispatchPointerAndClick(targetEl);
            } else if (step.action === "click") {
              dispatchPointerAndClick(targetEl);
            } else if (step.action === "type") {
              const previousValue =
                targetEl instanceof HTMLInputElement || targetEl instanceof HTMLTextAreaElement
                  ? targetEl.value
                  : targetEl instanceof HTMLElement && targetEl.isContentEditable
                    ? (targetEl.textContent ?? "")
                    : "";
              domUndoSteps.push({
                kind: "dom_value",
                targetId: targetEl.getAttribute("data-omni-ui-id") ?? step.targetId,
                targetLabel: step.targetLabel,
                previousValue,
              });
              dispatchTypeAction(targetEl, step.value ?? "");
            } else if (step.action === "select") {
              const previousValue =
                targetEl instanceof HTMLSelectElement ? targetEl.value : undefined;
              if (previousValue !== undefined) {
                domUndoSteps.push({
                  kind: "dom_value",
                  targetId: targetEl.getAttribute("data-omni-ui-id") ?? step.targetId,
                  targetLabel: step.targetLabel,
                  previousValue,
                });
              }
              await dispatchSelectAction(targetEl, step.value ?? "", signal);
            }

            await abortableSleep(POST_ACTION_PAUSE_MS, signal);
          }

          completedSteps += 1;
          if (activeRunRef.current?.planId === plan.id) {
            activeRunRef.current.completedSteps = completedSteps;
          }

          setActivePlanProgress((prev) => {
            const current = prev[messageId];
            if (!current) return prev;
            return {
              ...prev,
              [messageId]: {
                ...current,
                completedSteps,
                stepStatuses: {
                  ...current.stepStatuses,
                  [step.id]: "done",
                },
              },
            };
          });
        }

        setCursorState((prev) => ({
          ...prev,
          visible: false,
          targetRect: null,
        }));

        if (plan.mode === "inspect") {
          await abortableSleep(INSPECT_SETTLE_PAUSE_MS, signal);
        }

        if (activeRunRef.current?.planId === plan.id) {
          activeRunRef.current = null;
        }
        if (completedSteps > 0 && (bridgeRestores.length > 0 || domUndoSteps.length > 0 || didNavigate)) {
          undoRecordsRef.current[messageId] = {
            planId: plan.id,
            bridgeRestores,
            domSteps: [...domUndoSteps].reverse(),
            previousPath: didNavigate ? initialPath : null,
          };
          setUndoAvailableIds((prev) => ({ ...prev, [messageId]: true }));
        }
        setIsRunning(false);
        setActivePlanProgress((prev) => {
          const current = prev[messageId];
          if (!current) return prev;
          return {
            ...prev,
            [messageId]: {
              ...current,
              status: "completed",
              completedSteps,
            },
          };
        });

        if (plan.mode === "inspect") {
          const uiSnapshot = collectWorkspaceUiSnapshot();
          const pageContext = getPageContext?.();
          await submitUiInspectionResult({
            messageId,
            workspaceId,
            planId: plan.id,
            ...(uiSnapshot ? { uiSnapshot } : {}),
            ...(pageContext ? { pageContext } : {}),
          }).catch(async () => {
            await resolveUiActionPlan({
              messageId,
              workspaceId,
              planId: plan.id,
              status: "completed",
              completedSteps,
            }).catch(() => {});
          });
        } else {
          await resolveUiActionPlan({
            messageId,
            workspaceId,
            planId: plan.id,
            status: "completed",
            completedSteps,
          }).catch(() => {});
        }
      } catch (error: unknown) {
        if (isAbortError(error)) {
          // stopActivePlan handles cleanup when user stops; handle unmount abort cleanly too.
          if (activeRunRef.current?.planId === plan.id) {
            activeRunRef.current = null;
            setIsRunning(false);
            setCursorState((prev) => ({
              ...prev,
              visible: false,
              targetRect: null,
            }));
          }
          return;
        }

        const errMessage =
          error instanceof Error ? error.message : "Could not complete UI action step.";
        if (activeRunRef.current?.planId === plan.id) {
          activeRunRef.current = null;
        }
        if (completedSteps > 0 && (bridgeRestores.length > 0 || domUndoSteps.length > 0 || didNavigate)) {
          undoRecordsRef.current[messageId] = {
            planId: plan.id,
            bridgeRestores,
            domSteps: [...domUndoSteps].reverse(),
            previousPath: didNavigate ? initialPath : null,
          };
          setUndoAvailableIds((prev) => ({ ...prev, [messageId]: true }));
        }
        setIsRunning(false);
        setCursorState((prev) => ({
          ...prev,
          visible: false,
          targetRect: null,
        }));

        setActivePlanProgress((prev) => {
          const current = prev[messageId];
          if (!current) return prev;
          const nextStatuses: Record<string, StepProgressStatus> = {};
          for (const [stepId, status] of Object.entries(current.stepStatuses)) {
            if (status === "active") {
              nextStatuses[stepId] = "error";
            } else if (status === "done") {
              nextStatuses[stepId] = "done";
            } else {
              nextStatuses[stepId] = "stopped";
            }
          }
          return {
            ...prev,
            [messageId]: {
              ...current,
              status: "error",
              stepStatuses: nextStatuses,
              completedSteps,
              error: errMessage,
            },
          };
        });

        toast.error(errMessage);
        if (plan.mode === "inspect") {
          const uiSnapshot = collectWorkspaceUiSnapshot();
          const pageContext = getPageContext?.();
          await submitUiInspectionResult({
            messageId,
            workspaceId,
            planId: plan.id,
            ...(uiSnapshot ? { uiSnapshot } : {}),
            ...(pageContext ? { pageContext } : {}),
            error: errMessage,
          }).catch(async () => {
            await resolveUiActionPlan({
              messageId,
              workspaceId,
              planId: plan.id,
              status: "stopped",
              completedSteps,
              error: errMessage,
            }).catch(() => {});
          });
        } else {
          await resolveUiActionPlan({
            messageId,
            workspaceId,
            planId: plan.id,
            status: "stopped",
            completedSteps,
            error: errMessage,
          }).catch(() => {});
        }
      }
    },
    [bridge, navigate, resolveUiActionPlan, stopActivePlan, submitUiInspectionResult],
  );

  const canUndo = useCallback(
    (messageId: Id<"roomMessages">): boolean =>
      Boolean(undoAvailableIds[messageId] && !undonePlanIds[messageId]),
    [undoAvailableIds, undonePlanIds],
  );

  const undoPlan = useCallback(
    async (messageId: Id<"roomMessages">): Promise<boolean> => {
      const record = undoRecordsRef.current[messageId];
      if (!record || undonePlanIds[messageId]) {
        return false;
      }

      if (record.previousPath) {
        navigate(record.previousPath);
      }

      for (const restore of record.bridgeRestores) {
        try {
          restore();
        } catch {
          // Continue applying remaining undo restores.
        }
      }

      if (record.bridgeRestores.length === 0) {
        for (const undoStep of record.domSteps) {
          try {
            const el = findTargetElement({
              id: "undo",
              action: undoStep.kind === "dom_toggle" ? "toggle" : "type",
              targetId: undoStep.targetId,
              targetLabel: undoStep.targetLabel,
            });
            if (undoStep.kind === "dom_toggle") {
              dispatchPointerAndClick(el);
            } else if (el instanceof HTMLSelectElement) {
              setNativeControlValue(el, undoStep.previousValue);
            } else {
              dispatchTypeAction(el, undoStep.previousValue);
            }
          } catch {
            // Skip elements no longer mounted in DOM.
          }
        }
      }

      setUndonePlanIds((prev) => ({ ...prev, [messageId]: true }));
      toast.success("Reverted Inspector changes");
      return true;
    },
    [navigate, undonePlanIds],
  );

  return (
    <AgentCursorContext.Provider
      value={{
        cursorState,
        activePlanProgress,
        isRunning,
        undonePlanIds,
        canUndo,
        undoPlan,
        runPlan,
        stopActivePlan,
      }}
    >
      {children}
    </AgentCursorContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalAgentCursor(): AgentCursorContextValue | null {
  return useContext(AgentCursorContext);
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAgentCursor(): AgentCursorContextValue {
  const ctx = useContext(AgentCursorContext);
  if (!ctx) {
    throw new Error("useAgentCursor must be used inside <AgentCursorProvider>.");
  }
  return ctx;
}
