"use client";

import { motion, useAnimationControls, type PanInfo } from "framer-motion";

interface Props {
  children: React.ReactNode;
  onDelete: () => void;
}

const ACTION_W = 96;

/** Wraps a list row; swipe left to reveal a delete action (iOS Mail style). */
export default function SwipeToDelete({ children, onDelete }: Props) {
  const controls = useAnimationControls();

  function handleDragEnd(_e: unknown, info: PanInfo) {
    if (info.offset.x < -ACTION_W / 2 || info.velocity.x < -400) {
      controls.start({ x: -ACTION_W });
    } else {
      controls.start({ x: 0 });
    }
  }

  return (
    <div className="lg-swipe">
      <button className="lg-swipe-action" onClick={onDelete} aria-label="Delete">
        <i className="fas fa-trash-can" />
      </button>
      <motion.div
        className="lg-swipe-fg"
        drag="x"
        dragConstraints={{ left: -ACTION_W, right: 0 }}
        dragElastic={0.08}
        animate={controls}
        onDragEnd={handleDragEnd}
        transition={{ type: "spring", stiffness: 500, damping: 40 }}
      >
        {children}
      </motion.div>
    </div>
  );
}
