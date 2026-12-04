import { useEffect, useId, useRef, useState, type RefObject } from "react";
import styles from "./screens.module.css";

export type Permission = "acceptEdits" | "bypass";

const PERMISSION_LABELS: [Permission, string][] = [
  ["acceptEdits", "acceptEdits"],
  ["bypass", "bypass, as in the pod"],
];

const PERMISSION_HELP: Record<Permission, string> = {
  acceptEdits:
    "The agent edits files in the folder without asking; a command or tool it was not allowed is refused, and it goes on without it. Claude runs with --permission-mode acceptEdits; Codex keeps its sandbox.",
  bypass:
    "The agent runs every command and tool without asking, as in the cluster's agent pod. Claude runs with --dangerously-skip-permissions, Codex with --dangerously-bypass-approvals-and-sandbox. Use it only on a folder you can afford to lose.",
};

/** The permission the agent works under, chosen from a select with a help popover. */
export default function PermissionChoice({ value, onChange }: { value: Permission; onChange: (permission: Permission) => void }) {
  const selectId = useId();
  const helpId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { isOpen, toggle } = usePopover(wrapperRef, buttonRef);

  return (
    <div className={styles.permission} ref={wrapperRef}>
      <label htmlFor={selectId}>Permission</label>
      <select id={selectId} value={value} onChange={(event) => onChange(event.target.value === "bypass" ? "bypass" : "acceptEdits")}>
        {PERMISSION_LABELS.map(([permission, label]) => (
          <option key={permission} value={permission}>
            {label}
          </option>
        ))}
      </select>
      <button type="button" ref={buttonRef} aria-label="About Permission" aria-expanded={isOpen} aria-controls={helpId} onClick={toggle}>
        ?
      </button>
      {isOpen && <PermissionHelp helpId={helpId} />}
    </div>
  );
}

function PermissionHelp({ helpId }: { helpId: string }) {
  return (
    <div role="dialog" id={helpId} aria-label="Permission" className={styles.permissionHelp}>
      <dl>
        {PERMISSION_LABELS.map(([permission, label]) => (
          <div key={permission}>
            <dt>{label}</dt>
            <dd>{PERMISSION_HELP[permission]}</dd>
          </div>
        ))}
      </dl>
      <p>Applies to agent stations only; workers and people are not affected.</p>
    </div>
  );
}

function usePopover(wrapperRef: RefObject<HTMLDivElement | null>, buttonRef: RefObject<HTMLButtonElement | null>) {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      buttonRef.current?.focus();
    };

    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !wrapperRef.current?.contains(event.target)) setIsOpen(false);
    };

    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("mousedown", closeOutside);

    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("mousedown", closeOutside);
    };
  }, [isOpen, wrapperRef, buttonRef]);

  return { isOpen, toggle: () => setIsOpen((open) => !open) };
}
