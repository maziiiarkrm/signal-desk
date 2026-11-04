// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CoinIcon } from './coin-icon';

afterEach(cleanup);

it('renders older ipfs.io coin logos through the working gateway without requiring a re-save', () => {
  const cid = 'bafkreibyb3hcn7gglvdqpmklfev3fut3eqv3kje54l3to3xzxxbgpt5wjm';
  const { container } = render(<CoinIcon name="PUMP" imageUrl={`https://ipfs.io/ipfs/${cid}`} />);
  expect(container.querySelector('img')?.getAttribute('src')).toBe(`https://gateway.pinata.cloud/ipfs/${cid}`);
});

it('renders ALON’s cf-ipfs.com logo through the working gateway', () => {
  const cid = 'QmavnBN2FbwW8o43KYBEQSnjYyGrRZKXbEN6N598dkFCLz';
  const { container } = render(<CoinIcon name="ALON" imageUrl={`https://cf-ipfs.com/ipfs/${cid}`} />);
  expect(container.querySelector('img')?.getAttribute('src')).toBe(`https://gateway.pinata.cloud/ipfs/${cid}`);
});

it('shows a provider logo and falls back when the image breaks', () => {
  const { container } = render(<CoinIcon name="PUMP" imageUrl="https://example.test/pump.png" />);
  const image = container.querySelector('img')!;
  expect(image.getAttribute('src')).toBe('https://example.test/pump.png');
  expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
  fireEvent.error(image);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('svg')).not.toBeNull();
});

it('tries a new logo after a previous URL failed', () => {
  const { container, rerender } = render(<CoinIcon name="PUMP" imageUrl="https://example.test/old.png" />);
  fireEvent.error(container.querySelector('img')!);
  rerender(<CoinIcon name="PUMP" imageUrl="https://example.test/new.png" />);
  expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.test/new.png');
});

it('uses a generic coin icon for missing or unsafe URLs', () => {
  const { container, rerender } = render(<CoinIcon name="PUMP" />);
  expect(container.querySelector('svg')).not.toBeNull();
  rerender(<CoinIcon name="PUMP" imageUrl="javascript:alert(1)" />);
  expect(container.querySelector('img')).toBeNull();
  rerender(<CoinIcon name="PUMP" imageUrl="https://secret@example.test/image.png" />);
  expect(container.querySelector('img')).toBeNull();
});
