'use client';

import React, { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export type DropdownOption = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
};

export function UiDropdown({
  ariaLabel,
  value,
  options,
  onChange,
  leading,
  className = '',
  disabled = false,
}: {
  ariaLabel: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  leading?: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selectedOption = options[selectedIndex];
  const enabledIndices = options.flatMap((option, index) => option.disabled ? [] : [index]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [open]);

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
  }

  function moveActive(direction: 1 | -1) {
    if (!enabledIndices.length) return;
    const currentPosition = enabledIndices.indexOf(activeIndex);
    const nextPosition = currentPosition < 0
      ? 0
      : (currentPosition + direction + enabledIndices.length) % enabledIndices.length;
    const nextIndex = enabledIndices[nextPosition];
    if (nextIndex !== undefined) setActiveIndex(nextIndex);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setActiveIndex(selectedIndex);
        setOpen(true);
      } else {
        moveActive(event.key === 'ArrowDown' ? 1 : -1);
      }
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      const firstIndex = enabledIndices[0];
      if (firstIndex !== undefined) setActiveIndex(firstIndex);
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      const lastIndex = enabledIndices[enabledIndices.length - 1];
      if (lastIndex !== undefined) setActiveIndex(lastIndex);
    } else if ((event.key === 'Enter' || event.key === ' ') && open) {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className={`ui-dropdown${open ? ' is-open' : ''}${leading ? ' has-leading' : ''} ${className}`.trim()}>
      {leading && <span className="ui-dropdown-leading" aria-hidden="true">{leading}</span>}
      <button
        type="button"
        role="combobox"
        className="ui-dropdown-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
        disabled={disabled}
        onClick={() => {
          if (open) setOpen(false);
          else { setActiveIndex(selectedIndex); setOpen(true); }
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="ui-dropdown-value">{selectedOption?.label ?? value}</span>
        <ChevronDown className="ui-dropdown-chevron" size={16} aria-hidden="true" />
      </button>
      {open && <div className="ui-dropdown-menu" id={`${id}-listbox`} role="listbox" aria-label={ariaLabel}>
        {options.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="option"
            id={`${id}-option-${index}`}
            className={`ui-dropdown-option${index === activeIndex ? ' is-active' : ''}${option.value === value ? ' is-selected' : ''}`}
            aria-selected={option.value === value}
            disabled={option.disabled}
            onMouseEnter={() => setActiveIndex(index)}
            onClick={() => choose(index)}
          >
            <span className="ui-dropdown-option-label">{option.label}</span>
            {option.value === value && <Check className="ui-dropdown-option-check" size={15} aria-hidden="true" />}
          </button>
        ))}
      </div>}
    </div>
  );
}
