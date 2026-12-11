import { useEffect, useRef, useState, type ReactNode } from 'react';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  labelledBy: string;
  maxHeightClass?: string;
  children: ReactNode;
}

const DISMISS_THRESHOLD_PX = 80;

export function BottomSheet({
  isOpen,
  onClose,
  labelledBy,
  maxHeightClass = 'max-h-[82vh]',
  children,
}: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDragY(0);
    setIsDragging(false);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    sheetRef.current?.focus();

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey, true);
      previouslyFocused?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const firstTouch = event.touches[0];
    if (!firstTouch) return;
    if (sheetRef.current && sheetRef.current.scrollTop > 0) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = firstTouch.clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const startY = touchStartYRef.current;
    const currentTouch = event.touches[0];
    if (startY === null || !currentTouch) return;
    const deltaY = currentTouch.clientY - startY;
    if (deltaY > 0) {
      setDragY(deltaY);
    } else {
      setDragY(0);
    }
  };

  const handleTouchEnd = () => {
    touchStartYRef.current = null;
    setIsDragging(false);
    if (dragY > DISMISS_THRESHOLD_PX) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className={`w-full max-w-lg bg-card border-t border-line rounded-t-2xl p-5 sm:p-6 shadow-2xl ${maxHeightClass} overflow-y-auto safe-bottom outline-none ${
          isDragging ? '' : 'transition-transform duration-200 ease-out'
        }`}
        style={{
          transform: dragY > 0 ? `translateY(${String(dragY)}px)` : undefined,
        }}
        onClick={(e) => {
          e.stopPropagation();
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="w-10 h-1 bg-line rounded-full mx-auto mb-4"
          aria-hidden="true"
        />
        {children}
      </div>
    </div>
  );
}
