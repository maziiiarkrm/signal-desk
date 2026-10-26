/** Documented FomoAPI WebSocket trader subscription frame. */
export function buildFomoSubscribeFrame(trader: string): string {
  return JSON.stringify({ action: 'subscribe', trader });
}
