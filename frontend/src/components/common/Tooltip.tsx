import React, { useId, useState } from 'react';

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  maxWidth?: number | string;
}

export function Tooltip({ content, children, maxWidth = 240 }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const child = React.cloneElement(children, {
    'aria-describedby': id,
    onFocus: (e: React.FocusEvent) => {
      children.props.onFocus?.(e);
      setOpen(true);
    },
    onBlur: (e: React.FocusEvent) => {
      children.props.onBlur?.(e);
      setOpen(false);
    },
    onMouseEnter: (e: React.MouseEvent) => {
      children.props.onMouseEnter?.(e);
      setOpen(true);
    },
    onMouseLeave: (e: React.MouseEvent) => {
      children.props.onMouseLeave?.(e);
      setOpen(false);
    },
  } as any);

  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      {child}
      <span
        id={id}
        role="tooltip"
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 'calc(100% + 6px)',
          transform: 'translateX(-50%)',
          maxWidth,
          padding: '4px 8px',
          borderRadius: 4,
          background: 'var(--surface-elevated, #111827)',
          color: 'var(--text-primary, #fff)',
          fontSize: '0.75rem',
          lineHeight: 1.3,
          whiteSpace: 'normal',
          wordBreak: 'break-word',
          zIndex: 20,
          display: open ? 'block' : 'none',
          pointerEvents: 'none',
        }}
      >
        {content}
      </span>
    </span>
  );
}

export default Tooltip;
