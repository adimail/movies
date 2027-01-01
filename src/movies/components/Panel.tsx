import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import * as m from "framer-motion/m";

interface PanelProps {
  title: ReactNode;
  aside?: ReactNode;
  /** Id of the button that toggles this panel, so clicking it does not close and reopen it. */
  anchorId: string;
  onClose: () => void;
  style?: CSSProperties;
  children: ReactNode;
}

/** The drop-down surface shared by settings, help and bookmarks. */
export function Panel({ title, aside, anchorId, onClose, style, children }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target) || target.closest(`#${anchorId}`)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [anchorId, onClose]);

  return (
    <m.div
      ref={ref}
      role="dialog"
      aria-label={typeof title === "string" ? title : undefined}
      className="panel scroll-thin"
      style={style}
      initial={{ opacity: 0, y: -10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.14 } }}
      transition={{ type: "spring", stiffness: 520, damping: 36 }}
    >
      <div className="panel-head">
        <span>{title}</span>
        {aside}
      </div>
      {children}
    </m.div>
  );
}
