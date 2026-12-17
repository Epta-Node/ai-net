import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';

let mockLanguage = 'en';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: {
      language: mockLanguage,
      resolvedLanguage: mockLanguage,
    },
  }),
}));

import { useTextDirection } from './useTextDirection';

function DirectionProbe() {
  const dir = useTextDirection();
  return <span data-testid="direction">{dir}</span>;
}

afterEach(() => {
  mockLanguage = 'en';
  document.documentElement.removeAttribute('dir');
  document.documentElement.removeAttribute('lang');
  document.documentElement.style.removeProperty('--text-direction');
});

describe('useTextDirection', () => {
  it('renders LTR for English and syncs the document', () => {
    mockLanguage = 'en';
    render(<DirectionProbe />);

    expect(screen.getByTestId('direction')).toHaveTextContent('ltr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
  });

  it('switches to RTL for an RTL locale without breaking the render', () => {
    mockLanguage = 'ar';
    render(<DirectionProbe />);

    expect(screen.getByTestId('direction')).toHaveTextContent('rtl');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.style.getPropertyValue('--text-direction')).toBe('rtl');
  });

  it('updates when the language changes', () => {
    mockLanguage = 'en';
    const { rerender } = render(<DirectionProbe />);
    expect(screen.getByTestId('direction')).toHaveTextContent('ltr');

    act(() => {
      mockLanguage = 'he';
    });
    rerender(<DirectionProbe />);

    expect(screen.getByTestId('direction')).toHaveTextContent('rtl');
    expect(document.documentElement.dir).toBe('rtl');
  });
});
