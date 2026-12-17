import React, { useState } from 'react';
import { CopyButton } from './CopyButton';

export interface TruncatedAddressProps {
  address: string;
  lead?: number;
  tail?: number;
  showCopy?: boolean;
}

export function truncateAddress(address: string, lead = 4, tail = 3): string {
  if (!address) return '';
  if (address.length <= lead + tail + 1) return address;
  return `${address.slice(0, lead)}…${address.slice(-tail)}`;
}

export function TruncatedAddress({ address, lead = 4, tail = 3, showCopy = false }: TruncatedAddressProps) {
  const [expanded, setExpanded] = useState(false);
  const canToggle = address.length > lead + tail + 1;
  const display = expanded || !canToggle ? address : truncateAddress(address, lead, tail);

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <span title={address} style={{ fontFamily: 'monospace', wordBreak: expanded ? 'break-all' : 'normal' }}>
        {display}
      </span>
      {canToggle && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse address' : 'Expand address'}
          style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', cursor: 'pointer', textDecoration: 'underline', fontSize: '0.75rem' }}
        >
          {expanded ? 'Hide' : 'Show'}
        </button>
      )}
      {showCopy && <CopyButton text={address} label="" copiedLabel="" aria-label="Copy address" iconSize={12} />}
    </span>
  );
}

export default TruncatedAddress;
