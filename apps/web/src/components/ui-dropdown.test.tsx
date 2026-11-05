// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiDropdown } from './ui-dropdown.js';

afterEach(cleanup);

describe('UiDropdown', () => {
  it('opens a styled option menu and supports keyboard selection', () => {
    const onChange = vi.fn();
    render(<UiDropdown
      ariaLabel="Choose chain"
      value="all"
      onChange={onChange}
      options={[
        { value: 'all', label: 'All chains' },
        { value: 'solana', label: 'Solana' },
        { value: 'robinhood', label: 'Robinhood Chain' },
      ]}
    />);

    const trigger = screen.getByRole('combobox', { name: 'Choose chain' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('solana');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('closes when Escape is pressed and dismisses on outside clicks', () => {
    const { getByRole } = render(<>
      <UiDropdown ariaLabel="Choose chain" value="all" onChange={() => undefined} options={[
        { value: 'all', label: 'All chains' },
        { value: 'solana', label: 'Solana' },
      ]} />
      <button type="button">Outside</button>
    </>);
    const trigger = getByRole('combobox', { name: 'Choose chain' });

    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(trigger);
    fireEvent.pointerDown(getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
