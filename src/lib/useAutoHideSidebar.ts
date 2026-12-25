import { useCallback, useEffect, useRef, useState } from 'react';

type SidebarMode = 'pinned' | 'auto';

export interface AutoHideSidebarState {
  /** True when the sidebar stays pinned in the flex layout (default). */
  isPinned: boolean;
  /** True when the floating sidebar is temporarily revealed via edge hover or toggle. */
  isHovered: boolean;
  /** True when the sidebar should be visually on screen. */
  isVisible: boolean;
  togglePin: () => void;
  handleEdgeEnter: () => void;
  handleSidebarEnter: () => void;
  handleSidebarLeave: () => void;
  openTemporarily: () => void;
  closeTemporarily: () => void;
}

const LEAVE_DELAY_MS = 220;

function readInitialMode(storageKey: string): SidebarMode {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return saved === 'auto' ? 'auto' : 'pinned';
  } catch {
    return 'pinned';
  }
}

export function useAutoHideSidebar(storageKey: string): AutoHideSidebarState {
  const [mode, setMode] = useState<SidebarMode>(() => readInitialMode(storageKey));
  const [isHovered, setIsHovered] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);

  const clearLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearLeaveTimer();
  }, [clearLeaveTimer]);

  const togglePin = useCallback(() => {
    clearLeaveTimer();
    setMode((prev) => {
      const next: SidebarMode = prev === 'pinned' ? 'auto' : 'pinned';
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // Ignore storage errors (private mode / quota).
      }
      setIsHovered(false);
      return next;
    });
  }, [clearLeaveTimer, storageKey]);

  const handleEdgeEnter = useCallback(() => {
    if (mode !== 'auto') return;
    clearLeaveTimer();
    setIsHovered(true);
  }, [clearLeaveTimer, mode]);

  const handleSidebarEnter = useCallback(() => {
    if (mode !== 'auto') return;
    clearLeaveTimer();
    setIsHovered(true);
  }, [clearLeaveTimer, mode]);

  const handleSidebarLeave = useCallback(() => {
    if (mode !== 'auto') return;
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
      leaveTimerRef.current = null;
    }, LEAVE_DELAY_MS);
  }, [clearLeaveTimer, mode]);

  const openTemporarily = useCallback(() => {
    if (mode !== 'auto') return;
    clearLeaveTimer();
    setIsHovered(true);
  }, [clearLeaveTimer, mode]);

  const closeTemporarily = useCallback(() => {
    clearLeaveTimer();
    setIsHovered(false);
  }, [clearLeaveTimer]);

  const isPinned = mode === 'pinned';
  const isVisible = isPinned || isHovered;

  return {
    isPinned,
    isHovered,
    isVisible,
    togglePin,
    handleEdgeEnter,
    handleSidebarEnter,
    handleSidebarLeave,
    openTemporarily,
    closeTemporarily,
  };
}
