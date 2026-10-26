import { describe, expect, it } from 'vitest';
import { buildFomoSubscribeFrame } from './fomo-stream.js';

describe('FomoAPI stream subscription', () => {
  it('builds the documented trader filter frame', () => {
    expect(buildFomoSubscribeFrame('public_trader')).toBe(
      '{"action":"subscribe","trader":"public_trader"}',
    );
  });
});
