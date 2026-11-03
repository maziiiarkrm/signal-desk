'use client';

import React from 'react';
import Image from 'next/image';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  CircleDot,
  Clock3,
  Coins,
  LockKeyhole,
  Layers3,
  Radio,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { RobinhoodChainLogo, SolLogo } from './network-logos';

type FlowStep = {
  title: string;
  detail: string;
};

function WorkflowIllustration({
  id,
  label,
  steps,
  result,
  accent = '#c7f43b',
}: {
  id: string;
  label: string;
  steps: [FlowStep, FlowStep, FlowStep];
  result: string;
  accent?: string;
}) {
  return (
    <figure className="public-flow-figure">
      <svg
        className="public-flow-svg"
        viewBox="0 0 600 276"
        role="img"
        aria-labelledby={`${id}-title ${id}-description`}
      >
        <title id={`${id}-title`}>{label} workflow</title>
        <desc id={`${id}-description`}>{steps.map((step) => step.title).join(', ')}. {result}</desc>
        <rect width="600" height="276" rx="18" fill="#171b19" />
        <path d="M0 58H600M0 116H600M0 174H600M0 232H600M75 0V276M150 0V276M225 0V276M300 0V276M375 0V276M450 0V276M525 0V276" stroke="white" strokeOpacity=".025" />
        <circle cx="545" cy="39" r="94" fill={accent} fillOpacity=".045" />
        <text x="24" y="31" fill="#bec5be" fontSize="9" fontWeight="700" letterSpacing="1.5" fontFamily="Inter, Arial, sans-serif">SIGNALDESK / WORKFLOW PREVIEW</text>
        <circle cx="552" cy="28" r="3" fill={accent} />
        <text x="563" y="31" textAnchor="end" fill="#858d86" fontSize="8" fontWeight="600" letterSpacing="1" fontFamily="Inter, Arial, sans-serif">ILLUSTRATIVE</text>

        <path d="M184 145H218M380 145H414" stroke={accent} strokeOpacity=".58" strokeWidth="1.5" strokeDasharray="3 4" />
        <path d="m211 140 7 5-7 5M407 140l7 5-7 5" fill="none" stroke={accent} strokeOpacity=".8" strokeWidth="1.5" />

        {steps.map((step, index) => {
          const x = 22 + index * 198;
          return (
            <g key={`${id}-${step.title}`}>
              <rect x={x} y="84" width="162" height="122" rx="12" fill="#202522" stroke="white" strokeOpacity=".09" />
              <rect x={x + 13} y="98" width="25" height="25" rx="8" fill={accent} fillOpacity=".11" stroke={accent} strokeOpacity=".26" />
              <text x={x + 25.5} y="115" textAnchor="middle" fill={accent} fontSize="10" fontWeight="700" fontFamily="Inter, Arial, sans-serif">0{index + 1}</text>
              <text x={x + 47} y="108" fill="#838c84" fontSize="7" fontWeight="700" letterSpacing="1" fontFamily="Inter, Arial, sans-serif">STEP {index + 1}</text>
              <circle cx={x + 143} cy="110" r="3" fill={index === 2 ? '#5ed5c5' : accent} fillOpacity={index === 2 ? '.9' : '.65'} />
              <text x={x + 13} y="157" fill="#f1f3ee" fontSize="12" fontWeight="650" fontFamily="Inter, Arial, sans-serif">{step.title}</text>
              <text x={x + 13} y="177" fill="#98a099" fontSize="8.5" fontFamily="Inter, Arial, sans-serif">{step.detail}</text>
              <path d={`M${x + 13} 190H${x + 149}`} stroke="white" strokeOpacity=".07" />
            </g>
          );
        })}

        <rect x="22" y="222" width="556" height="34" rx="9" fill={accent} fillOpacity=".075" stroke={accent} strokeOpacity=".19" />
        <circle cx="39" cy="239" r="4" fill={accent} />
        <text x="52" y="242" fill="#dce4d9" fontSize="9" fontWeight="600" fontFamily="Inter, Arial, sans-serif">{result}</text>
        <text x="565" y="242" textAnchor="end" fill="#788078" fontSize="7" fontWeight="650" letterSpacing=".8" fontFamily="Inter, Arial, sans-serif">PRIVATE RULE</text>
      </svg>
      <ol className="public-flow-mobile">
        {steps.map((step, index) => (
          <li key={`${id}-mobile-${step.title}`}>
            <span>0{index + 1}</span>
            <div><b>{step.title}</b><small>{step.detail}</small></div>
            {index < steps.length - 1 && <ArrowRight size={13} />}
          </li>
        ))}
        <li className="public-flow-mobile-result"><Check size={14} /><b>{result}</b></li>
      </ol>
      <figcaption>Example workflow · No live account data shown</figcaption>
    </figure>
  );
}

function Brand() {
  return (
    <a className="public-brand" href="/" aria-label="SignalDesk home">
      <span className="public-brand-icon"><Activity size={18} /></span>
      <span>SignalDesk</span>
    </a>
  );
}

function PumpFunLogo({ size = 18 }: { size?: number }) {
  return (
    <Image
      className="public-platform-logo"
      src="/pumpfun-logo.png"
      alt=""
      width={size}
      height={size}
    />
  );
}

function FomoLogo({ size = 18 }: { size?: number }) {
  return (
    <Image
      className="public-platform-logo"
      src="/fomo-logo.png"
      alt=""
      width={size}
      height={size}
    />
  );
}

function HeroWorkspacePreview() {
  return (
    <div className="public-workspace-stage" aria-label="Illustrative SignalDesk workspace preview">
      <div className="public-stage-orbit public-stage-orbit-a" aria-hidden="true" />
      <div className="public-stage-orbit public-stage-orbit-b" aria-hidden="true" />
      <article className="public-workspace-card">
        <header className="public-workspace-head">
          <div className="public-window-dots" aria-hidden="true"><i /><i /><i /></div>
          <span>YOUR PRIVATE WORKSPACE</span>
          <LockKeyhole size={13} />
        </header>
        <div className="public-workspace-title-row">
          <div>
            <span className="public-preview-overline">PRIVATE WORKSPACE · OVERVIEW</span>
            <h2>Keep a closer watch.</h2>
          </div>
          <span className="public-preview-icon"><Activity size={17} /></span>
        </div>
        <div className="public-preview-stats">
          <div><span>WATCHED</span><b>Traders <i>+ coins</i></b></div>
          <div><span>NETWORKS</span><b><SolLogo size={14} /> Solana <RobinhoodChainLogo size={14} /> Robinhood</b></div>
        </div>
        <div className="public-preview-rule">
          <div className="public-preview-rule-icon"><CircleDot size={15} /></div>
          <div className="public-preview-rule-copy">
            <span>COMBO RULE · EXAMPLE</span>
            <b>2 of 3 tracked wallets hold a saved coin</b>
            <small>Fresh balance check · repeat setting: once per streak</small>
          </div>
          <span className="public-preview-rule-state"><Check size={12} /> READY</span>
        </div>
        <div className="public-preview-feed-head"><span>RECENT SIGNAL</span><span>EXAMPLE</span></div>
        <div className="public-preview-event">
          <span className="public-event-bell"><Bell size={15} /></span>
          <div><b>A rule matched</b><small>Asset · wallet · balance freshness · checked at</small></div>
          <ArrowUpRight size={15} />
        </div>
        <div className="public-preview-foot"><span><i /> Data status stays visible</span><span>EMAIL · TELEGRAM</span></div>
      </article>
      <div className="public-floating-note note-fresh"><span><i /> FRESHNESS-AWARE</span><b>Unknown stays unknown</b></div>
      <div className="public-floating-note note-private"><ShieldCheck size={13} /><span>Private by default</span></div>
    </div>
  );
}

export function LandingPage() {
  return (
    <main className="landing-page public-landing" id="landing-top">
      <div className="landing-grid-glow" aria-hidden="true" />
      <header className="public-nav">
        <Brand />
        <nav aria-label="Explore SignalDesk">
          <a href="#landing-top">Home</a>
          <a href="#workflow">How it works</a>
          <a href="#networks">Networks</a>
          <a href="#coins">Coins</a>
          <a href="#research">Research sources</a>
          <a href="#privacy">Privacy</a>
        </nav>
        <a className="public-nav-cta" href="/settings">Sign in <ArrowUpRight size={14} /></a>
      </header>

      <section className="public-hero" aria-labelledby="landing-title">
        <div className="public-hero-copy">
          <span className="public-eyebrow"><i /> PRIVATE ON-CHAIN RESEARCH, MADE ACTIONABLE</span>
          <h1 id="landing-title">Watch the wallets.<br />Catch the <em>signal.</em></h1>
          <p className="public-hero-lead">
            SignalDesk turns the Traders, wallet addresses, and coins you care about into clear, configurable alerts—so you can see what matched, where it happened, and how fresh the data is.
          </p>
          <div className="public-hero-actions">
            <a className="public-primary-button" href="/settings">Open your workspace <ArrowRight size={16} /></a>
            <a className="public-text-button" href="#workflow">Explore the workflow <ArrowDownRight size={15} /></a>
          </div>
          <div className="public-hero-footnote"><ShieldCheck size={15} /><span>Your watchlists, rules, and delivery settings live in your private workspace.</span></div>
          <div className="public-network-ribbon" aria-label="Supported networks and research providers">
            <span>SUPPORTED NETWORKS</span>
            <b><SolLogo size={17} /> Solana</b>
            <b><RobinhoodChainLogo size={17} /> Robinhood Chain</b>
          </div>
        </div>
        <HeroWorkspacePreview />
      </section>

      <section className="public-section public-workflow-section" id="workflow">
        <div className="public-section-heading">
          <span className="public-section-kicker">ONE WORKFLOW, BUILT AROUND YOUR RESEARCH</span>
          <h2>Decide what matters.<br /><em>Let the checks do the watching.</em></h2>
          <p>Organize your targets, define a rule, then review a notification with the match and its data status—not just a mystery ping.</p>
        </div>
        <div className="public-workflow-board">
          <div className="public-workflow-board-aside">
            <span className="public-board-index">THE SIGNAL LOOP <b>01—03</b></span>
            <h3>From your watchlist<br />to a useful next step.</h3>
            <p>Everything starts with your choices. SignalDesk checks the conditions you define and keeps the result attached to the right wallet, asset, and time.</p>
            <div className="public-board-note"><Clock3 size={15} /><span>The monitoring interval is deployment-set; delivery repeats are configurable per rule.</span></div>
          </div>
          <WorkflowIllustration
            id="signal-loop"
            label="The SignalDesk signal loop"
            steps={[
              { title: 'Choose targets', detail: 'Traders · wallets · coins' },
              { title: 'Define a rule', detail: 'Any · all · count threshold' },
              { title: 'Review a signal', detail: 'Match · source · freshness' },
            ]}
            result="A clear match, with the context that explains it"
          />
        </div>
      </section>

      <section className="public-section public-network-section" id="networks">
        <div className="public-section-heading public-section-heading-row">
          <div>
            <span className="public-section-kicker">NETWORKS &amp; ON-CHAIN CHECKS</span>
            <h2>Follow activity across<br /><em>the chains you use.</em></h2>
          </div>
          <p>Save a wallet once. SignalDesk checks supported balances on a schedule and makes data freshness part of the result.</p>
        </div>
        <div className="public-case-grid">
          <article className="public-case-card">
            <div className="public-case-copy">
              <div className="public-case-brand"><SolLogo size={17} /><span>SOLANA</span><span className="public-case-number">CASE 01</span></div>
              <h3>Keep an eye on<br />your Solana watchlist.</h3>
              <p>Group addresses into private Traders, choose the coins to watch, and alert when the latest available holdings satisfy your rule.</p>
              <ul className="public-feature-list">
                <li><Check size={14} /> Add wallets by address or organize them by Trader</li>
                <li><Check size={14} /> Check current token holdings with public RPC</li>
                <li><Check size={14} /> See stale or unavailable data instead of a false negative</li>
              </ul>
              <span className="public-case-footnote">Optional parsed trade history can be added with a configured provider.</span>
            </div>
            <WorkflowIllustration
              id="solana-flow"
              label="Solana wallet alert"
              accent="#a18bff"
              steps={[
                { title: 'Saved wallet', detail: 'Your Trader · Solana' },
                { title: 'Fresh balance', detail: 'Token holdings checked' },
                { title: 'Rule matched', detail: 'Notify on your terms' },
              ]}
              result="Solana holdings → your private alert rule"
            />
          </article>

          <article className="public-case-card public-case-card-reverse">
            <div className="public-case-copy">
              <div className="public-case-brand"><RobinhoodChainLogo size={17} /><span>ROBINHOOD CHAIN</span><span className="public-case-number">CASE 02</span></div>
              <h3>Keep an eye on<br />your EVM watchlist.</h3>
              <p>Monitor saved Robinhood Chain wallets and tokens with balance-based rules. Network status and data recency stay visible while the worker checks.</p>
              <ul className="public-feature-list">
                <li><Check size={14} /> Save EVM wallet addresses and watched assets</li>
                <li><Check size={14} /> Use RPC balance snapshots for holdings checks</li>
                <li><Check size={14} /> Add Bitquery history when that provider is configured</li>
              </ul>
              <span className="public-case-footnote">Public RPC endpoints can be rate-limited; delayed data is surfaced.</span>
            </div>
            <WorkflowIllustration
              id="robinhood-flow"
              label="Robinhood Chain balance alert"
              accent="#5ed5c5"
              steps={[
                { title: 'EVM wallet', detail: 'Robinhood Chain' },
                { title: 'RPC snapshot', detail: 'Balances + status' },
                { title: 'Alert delivered', detail: 'Email or Telegram' },
              ]}
              result="Robinhood Chain balance → a signal you can verify"
            />
          </article>
        </div>
      </section>

      <section className="public-section public-coins-section" id="coins">
        <div className="public-coin-art-wrap">
          <div className="public-coin-art-orbit" aria-hidden="true" />
          <article className="public-coin-builder" aria-label="Illustrative coin combination rule">
            <div className="public-builder-head"><span><Coins size={15} /> COIN WATCHLIST</span><span>PRIVATE</span></div>
            <div className="public-coin-row"><span className="public-coin-token token-a">A</span><div><b>Coin Alpha</b><small>Solana · saved mint</small></div><Check size={14} /></div>
            <div className="public-coin-row"><span className="public-coin-token token-b">B</span><div><b>Coin Beta</b><small>Solana · saved mint</small></div><Check size={14} /></div>
            <div className="public-coin-row"><span className="public-coin-token token-c">C</span><div><b>Coin Gamma</b><small>Robinhood Chain · saved mint</small></div><Check size={14} /></div>
            <div className="public-logic-rule"><span>COMBO CONDITION</span><strong><b>2</b> of <b>3</b> watched holders</strong><small>hold at least one selected coin</small></div>
            <div className="public-logic-result"><span><Zap size={14} /></span><div><b>Threshold reached</b><small>Matched wallets and coins are attached to the alert.</small></div></div>
          </article>
        </div>
        <div className="public-section-heading public-coin-copy">
          <span className="public-section-kicker">COINS &amp; COMBINED RULES</span>
          <h2>Watch the assets.<br /><em>Not just the accounts.</em></h2>
          <p>Choose coins by network and mint, then combine them with your private Trader and wallet lists. Build a focused rule instead of paging through unrelated activity.</p>
          <div className="public-coin-points">
            <div><span>01</span><p><b>Save the exact asset</b><small>Network + token address keep your watchlist unambiguous.</small></p></div>
            <div><span>02</span><p><b>Choose the match logic</b><small>Any, all, or a minimum number of watched holders.</small></p></div>
            <div><span>03</span><p><b>Control the repeat</b><small>Once per qualifying streak, every check, or the first N checks.</small></p></div>
          </div>
          <a className="public-inline-link" href="/settings">Build your watchlist <ArrowRight size={14} /></a>
        </div>
      </section>

      <section className="public-section public-research-section" id="research">
        <div className="public-section-heading public-section-heading-row">
          <div>
            <span className="public-section-kicker">COMING SOON · RESEARCH INTEGRATIONS</span>
            <h2>More research sources.<br /><em>Still your rules.</em></h2>
          </div>
          <p>FOMO and Pump.fun integrations are on the roadmap. The goal: bring useful discovery and live activity into one workflow, while keeping your watchlist and alert decisions private.</p>
        </div>
        <div className="public-provider-grid">
          <article className="public-provider-card">
            <div className="public-provider-topline"><PumpFunLogo size={24} /><span>PUMP.FUN</span><span className="public-coming-soon">COMING SOON</span></div>
            <h3>Follow launches, tokens,<br />and wallet activity.</h3>
            <p>Planned Pump.fun support will use PumpDev’s live feed to bring new launches, activity on saved mints, and trades from saved Solana wallets into your research workflow.</p>
            <ul className="public-upcoming-list">
              <li><span>01</span>See new launches as they arrive</li>
              <li><span>02</span>Follow trades on selected tokens and wallets</li>
              <li><span>03</span>Review events beside your private watchlist</li>
            </ul>
            <div className="public-provider-note"><Radio size={14} /><span>We’ll start with live events; profile discovery and historical context depend on available provider data.</span></div>
          </article>

          <article className="public-provider-card public-provider-card-fomo">
            <div className="public-provider-topline"><FomoLogo size={24} /><span>FOMO</span><span className="public-coming-soon">COMING SOON</span></div>
            <h3>Discover traders.<br />Decide who to follow.</h3>
            <p>Planned FOMO support will add profile discovery and trader context—such as dossiers, wallet links, and positions—so you can research a trader before choosing what to monitor.</p>
            <ul className="public-upcoming-list">
              <li><span>01</span>Discover profiles through provider search</li>
              <li><span>02</span>Review wallet and position context</li>
              <li><span>03</span>Choose targets for your own alert rules</li>
            </ul>
            <div className="public-provider-note"><ShieldCheck size={14} /><span>Provider access and usage limits will apply. Provider credentials stay on the server, never in the browser.</span></div>
          </article>
        </div>
      </section>

      <section className="public-section public-context-section">
        <div className="public-context-heading">
          <span className="public-section-kicker">AN ALERT SHOULD ANSWER “WHY?”</span>
          <h2>A match is only useful<br /><em>when you can trust the context.</em></h2>
          <p>SignalDesk is designed to make the state of a check as clear as the rule itself.</p>
        </div>
        <div className="public-context-grid">
          <article><span className="public-context-icon"><Activity size={16} /></span><b>Freshness-aware</b><p>A stale or missing balance is shown as unknown—not quietly converted into “no match.”</p></article>
          <article><span className="public-context-icon"><Layers3 size={16} /></span><b>Match detail</b><p>See which Trader, wallet, coin, network, and condition contributed to a qualifying result.</p></article>
          <article><span className="public-context-icon"><Bell size={16} /></span><b>Delivery you control</b><p>Choose email or Telegram, then decide whether an alert repeats and for how many checks.</p></article>
        </div>
      </section>

      <section className="public-privacy-cta" id="privacy">
        <div className="public-privacy-glow" aria-hidden="true" />
        <div className="public-privacy-icon"><ShieldCheck size={21} /></div>
        <div className="public-privacy-copy">
          <span className="public-section-kicker">YOUR WATCHLIST. YOUR RULES. YOUR WORKSPACE.</span>
          <h2>Start with a signal<br />you actually care about.</h2>
          <p>Sign in to create your private workspace, organize your targets, and choose how you want to hear about a match.</p>
          <a className="public-primary-button" href="/settings">Open your workspace <ArrowRight size={16} /></a>
        </div>
        <div className="public-privacy-aside">
          <div><Check size={14} /><span>Private by account</span></div>
          <div><Check size={14} /><span>Multi-network research</span></div>
          <div><Check size={14} /><span>Rules you control</span></div>
          <span className="public-aside-caption"><Sparkles size={13} /> Less noise. Better context.</span>
        </div>
      </section>

      <footer className="public-footer">
        <Brand />
        <span>PRIVATE ON-CHAIN RESEARCH <i>·</i> SOLANA <i>·</i> ROBINHOOD CHAIN</span>
        <a href="/settings">Sign in <ArrowUpRight size={13} /></a>
      </footer>
      <p className="public-disclaimer">SignalDesk is a monitoring and research workspace, not a trading service. Data availability depends on configured network and provider sources; alerts do not execute transactions.</p>
    </main>
  );
}
