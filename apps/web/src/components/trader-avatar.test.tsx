// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TraderAvatar } from './trader-avatar';

afterEach(cleanup);

it('renders a saved picture with initials as a fallback for missing or broken images', () => {
  const { container, rerender } = render(<TraderAvatar name="Alice" avatarUrl="https://example.test/alice.png" />);
  const image = container.querySelector('img')!;
  expect(image.getAttribute('src')).toBe('https://example.test/alice.png');
  fireEvent.error(image);
  expect(container.querySelector('img')).toBeNull();
  expect(container.textContent).toBe('A');
  rerender(<TraderAvatar name="Bob" />);
  expect(container.textContent).toBe('B');
});
