import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';

export interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  iconSize?: number;
  /** Accessible label for icon-only usage (sets aria-label on the button). */
  'aria-label'?: string;
  /** Called after the text is successfully written to the clipboard. */
  onCopy?: () => void;
}

export const CopyButton: React.FC<CopyButtonProps> = ({
  text,
  label = 'Copy',
  copiedLabel = '✓ Copied!',
  className = '',
  style = {},
  iconSize = 14,
  'aria-label': ariaLabel,
  onCopy,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [failed, setFailed] = useState<boolean>(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setFailed(false);
      onCopy?.();
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error('Failed to copy to clipboard', err);
      setFailed(true);
      setTimeout(() => setFailed(false), 2000);
    }
  };

  const buttonStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    background: copied ? 'var(--success, #10b981)' : 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    color: '#ffffff',
    padding: '5px 10px',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '0.8rem',
    fontWeight: 600,
    transition: 'all 0.2s ease',
    outline: 'none',
    userSelect: 'none',
    ...style,
  };

  const visibleLabel = failed ? 'Copy failed' : copied ? copiedLabel : label;
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`copy-btn ${className}`}
      data-testid="copy-button"
      style={buttonStyle}
      aria-label={ariaLabel ?? (failed ? 'Copy failed' : copied ? 'Copied' : 'Copy to clipboard')}
      title={ariaLabel ?? (failed ? 'Copy failed' : 'Copy to clipboard')}
    >
      {copied ? <Check size={iconSize} color="#ffffff" /> : <Copy size={iconSize} color="#e2e8f0" />}
      {visibleLabel && <span aria-live="polite">{visibleLabel}</span>}
    </button>
  );
};

export default CopyButton;
