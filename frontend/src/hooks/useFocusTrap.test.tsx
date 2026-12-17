import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useFocusTrap } from './useFocusTrap';

function Dialog({ label, children }: { label: string; children?: React.ReactNode }) {
  const ref = useFocusTrap<HTMLDivElement>();
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={label}>
      <button>{label} first</button>
      <button>{label} last</button>
      {children}
    </div>
  );
}

function Page({ nested = false }: { nested?: boolean }) {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <button>behind</button>
      {open && (
        <Dialog label="outer">
          {nested && <button onClick={() => setInner(true)}>open inner</button>}
          {inner && <Dialog label="inner" />}
          <button onClick={() => setOpen(false)}>close</button>
        </Dialog>
      )}
    </>
  );
}

const tab = (shift = false) => fireEvent.keyDown(document, { key: 'Tab', shiftKey: shift });

describe('useFocusTrap (#1024)', () => {
  it('moves focus in, wraps Tab at both ends and restores focus on close', () => {
    render(<Page />);
    const opener = screen.getByText('open');
    opener.focus();
    fireEvent.click(opener);

    expect(screen.getByText('outer first')).toHaveFocus();
    tab(true);
    expect(screen.getByText('close')).toHaveFocus();
    tab();
    expect(screen.getByText('outer first')).toHaveFocus();

    fireEvent.click(screen.getByText('close'));
    expect(opener).toHaveFocus();
  });

  it('pulls focus back when it lands on content behind the dialog', () => {
    render(<Page />);
    fireEvent.click(screen.getByText('open'));
    act(() => screen.getByText('behind').focus());
    expect(screen.getByText('outer first')).toHaveFocus();
  });

  it('lets the innermost of nested dialogs own the keyboard', () => {
    render(<Page nested />);
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('open inner'));

    expect(screen.getByText('inner first')).toHaveFocus();
    // Shift+Tab wraps inside the inner dialog, not the outer one.
    tab(true);
    expect(screen.getByText('inner last')).toHaveFocus();
    tab();
    expect(screen.getByText('inner first')).toHaveFocus();
    // The outer dialog's own controls are "behind" the inner one now.
    act(() => screen.getByText('close').focus());
    expect(screen.getByText('inner first')).toHaveFocus();
  });
});
