import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import {
  X,
  CircleNotch as LoaderCircle,
  ArrowUpRight,
  Terminal,
  Warning as TriangleAlert,
} from "@phosphor-icons/react";
export function Logo() {
  return (
    <span className="brand">
      <svg
        className="logo-mark"
        viewBox="0 0 32 32"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          d="M10 1h12v3h4v4h3v13h-3v5h-4v4H10v-4H6v-5H3V8h3V4h4zm0 7v3H7v7h3v-4h4v5h4v-5h4v4h3v-7h-3V8h-3V6h-6v2zm0 12v4h3v3h6v-3h3v-4h-4v3h-4v-3z"
        />
      </svg>
      <span>
        AARAMBH <b>2.0</b>
      </span>
    </span>
  );
}
export function Modal({
  title,
  label,
  children,
  close,
  wide = false,
}: {
  title: string;
  label?: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dismiss = () => {
    const el = ref.current;
    if (!el || document.documentElement.dataset.motion !== "on") return close();
    if (el.dataset.closing === "yes") return;
    el.dataset.closing = "yes";
    el.animate(
      [{ opacity: 1, transform: "translateY(0) scale(1)" }, { opacity: 0, transform: "translateY(5px) scale(.992)" }],
      { duration: 140, easing: "ease-out", fill: "forwards" },
    ).finished.then(() => { if (el.isConnected) close(); }, () => {});
  };
  useEffect(() => {
    const dialog = ref.current;
    const prior = document.activeElement as HTMLElement;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = "";
      prior?.focus();
    };
  }, []);
  return (
    <dialog
      className={"dialog " + (wide ? "wide" : "")}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            dismiss();
        }
      }}
    >
      <div className="modal-head">
        <div>
          <div className="eyebrow">{label || "AARAMBH // EVENT CONSOLE"}</div>
          <h2>{title}</h2>
        </div>
        <button
          className="icon-button"
          onClick={dismiss}
          aria-label="Close dialog"
        >
          <X size={18} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
export function Load() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={18} /> Connecting to event console…
    </div>
  );
}
export function ErrorLine({ error }: { error: string }) {
  return error ? (
    <div className="error" role="alert">
      <TriangleAlert size={16} />
      {error}
    </div>
  ) : null;
}
export function SectionHead({
  n,
  kicker,
  title,
  right,
}: {
  n: string;
  kicker: string;
  title: string;
  right?: ReactNode;
}) {
  return (
    <div className="section-head">
      <div>
        <div className="eyebrow">
          <i />
          {n} / {kicker}
        </div>
        <h2>{title}</h2>
      </div>
      {right}
    </div>
  );
}
export function External({
  href,
  children,
  primary = false,
}: {
  href: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <a
      href={href}
      className={"btn " + (primary ? "primary" : "")}
      target="_blank"
      rel="noreferrer"
    >
      {children}
      <ArrowUpRight size={15} />
    </a>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <Terminal size={28} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
