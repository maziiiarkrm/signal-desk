'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import ForceGraph2D from 'react-force-graph-2d';
import { normalizeImageUrl } from '@cti/shared/image-urls';

type TraderNode = {
  id: string;
  type: 'trader';
  label: string;
  avatarUrl: string | null;
  platform: string;
  x?: number;
  y?: number;
};

type TokenNode = {
  id: string;
  type: 'token';
  label: string;
  tokenAddress: string;
  imageUrl?: string | null;
  totalValueUsd: number;
  x?: number;
  y?: number;
};

type GraphNode = TraderNode | TokenNode;

type GraphLink = {
  source: string;
  target: string;
  valueUsd: number;
};

type GraphData = {
  nodes: GraphNode[];
  links: GraphLink[];
};

const PLATFORM_COLOR: Record<string, string> = {
  fomo: '#0d9488',
  pumpfun: '#7c3aed',
  wallet: '#2563eb',
};

const TOKEN_COLOR = '#f59e0b';
const BG_COLOR = '#0a0a12';

function platformColor(platform: string): string {
  return PLATFORM_COLOR[platform] ?? '#6b7280';
}

function drawNode(
  node: GraphNode,
  ctx: CanvasRenderingContext2D,
  globalScale: number,
  logo?: HTMLImageElement,
) {
  const x = node.x ?? 0;
  const y = node.y ?? 0;
  const isTrader = node.type === 'trader';
  const r = isTrader ? 14 : 9;
  const color = isTrader ? platformColor((node as TraderNode).platform) : TOKEN_COLOR;

  // Glow halo
  ctx.beginPath();
  ctx.arc(x, y, r + 4, 0, Math.PI * 2);
  ctx.fillStyle = `${color}28`;
  ctx.fill();

  // Fill circle
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  // Inner text (initial / short symbol)
  const innerText = isTrader
    ? ((node as TraderNode).label?.[0] ?? '?').toUpperCase()
    : (node as TokenNode).label.slice(0, 4).toUpperCase();
  const fontSize = Math.max(6, 8 / Math.max(globalScale, 0.5));
  ctx.font = `bold ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  if (logo) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(logo, x - r, y - r, r * 2, r * 2);
    ctx.restore();
  } else ctx.fillText(innerText, x, y);

  // Label below
  const labelSize = Math.max(5, 7 / Math.max(globalScale, 0.5));
  ctx.font = `${labelSize}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(226,232,240,0.7)';
  const label = node.label ?? '';
  const maxLen = isTrader ? 12 : 8;
  ctx.fillText(
    label.length > maxLen ? `${label.slice(0, maxLen)}…` : label,
    x,
    y + r + 2,
  );
}

export default function WatchlistGraph() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [data, setData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [logos, setLogos] = useState<Map<string, HTMLImageElement>>(() => new Map());

  useEffect(() => {
    let cancelled = false;
    const urls = new Set(data?.nodes.flatMap((node) => node.type === 'token' && node.imageUrl ? [node.imageUrl] : []) ?? []);
    for (const url of urls) {
      const imageUrl = normalizeImageUrl(url);
      if (!imageUrl) continue;
      const image = new Image();
      image.referrerPolicy = 'no-referrer';
      image.onload = () => { if (!cancelled) setLogos((current) => new Map([...current, [url, image]])); };
      image.src = imageUrl;
    }
    return () => { cancelled = true; };
  }, [data]);

  // Measure container
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    obs.observe(el);
    setWidth(el.clientWidth);
    return () => obs.disconnect();
  }, []);

  // Fetch graph data
  useEffect(() => {
    let cancelled = false;
    fetch('/backend/api/v1/graph/watchlist', { credentials: 'include' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<GraphData>;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : 'Failed to load graph');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleNodeClick = useCallback(
    (node: GraphNode) => {
      if (node.type === 'trader') {
        const label = node.label;
        if (label) router.push(`/traders/${encodeURIComponent(label)}`);
      }
    },
    [router],
  );

  const nodeCanvasObject = useCallback(
    (node: GraphNode, ctx: CanvasRenderingContext2D, globalScale: number) =>
      drawNode(node, ctx, globalScale, node.type === 'token' && node.imageUrl ? logos.get(node.imageUrl) : undefined),
    [logos],
  );

  const getLinkColor = useCallback(
    () => 'rgba(148,163,184,0.18)',
    [],
  );

  const getLinkWidth = useCallback((link: unknown) => {
    const l = link as GraphLink;
    const v = l.valueUsd ?? 0;
    return Math.max(0.5, Math.min(4, Math.log10(v + 1) * 0.8));
  }, []);

  if (loading) {
    return (
      <div className="graph-loading" aria-label="Loading watchlist graph">
        <div className="graph-loading-bars">
          {[...Array(5)].map((_, i) => (
            <span key={i} style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </div>
        <p>Building your watchlist map…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="graph-empty">
        <p className="graph-empty-note">Could not load graph: {error}</p>
      </div>
    );
  }

  const hasNodes = data && data.nodes.length > 0;
  const hasLinks = data && data.links.length > 0;

  if (!hasNodes) {
    return (
      <div className="graph-empty">
        <div className="graph-empty-icon">⬡</div>
        <b>No data to visualise yet</b>
        <p className="graph-empty-note">
          Add FOMO or Pump.fun usernames to your watchlist. Once the worker syncs
          their positions you&apos;ll see a live holdings map here.
        </p>
        <a className="subtle-button" href="/watchlist">
          Open watchlist →
        </a>
      </div>
    );
  }

  if (!hasLinks) {
    return (
      <div className="graph-empty">
        <div className="graph-empty-icon">⬡</div>
        <b>Waiting for position data</b>
        <p className="graph-empty-note">
          Watchlist members found but no holdings are synced yet. The worker
          refreshes positions every 15 minutes.
        </p>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="graph-canvas-wrap">
      <ForceGraph2D
        graphData={data}
        width={width}
        height={500}
        backgroundColor={BG_COLOR}
        nodeCanvasObject={nodeCanvasObject}
        nodeCanvasObjectMode={() => 'replace'}
        nodeLabel={(node) => (node as GraphNode).label ?? ''}
        linkColor={getLinkColor}
        linkWidth={getLinkWidth}
        onNodeClick={handleNodeClick}
        nodeRelSize={6}
        cooldownTicks={200}
        enableNodeDrag
        enableZoomInteraction
        minZoom={0.3}
        maxZoom={6}
      />
      <div className="graph-legend">
        <span style={{ color: PLATFORM_COLOR.fomo }}>● FOMO</span>
        <span style={{ color: PLATFORM_COLOR.pumpfun }}>● Pump.fun</span>
        <span style={{ color: PLATFORM_COLOR.wallet }}>● Wallet</span>
        <span style={{ color: TOKEN_COLOR }}>● Token</span>
      </div>
    </div>
  );
}
