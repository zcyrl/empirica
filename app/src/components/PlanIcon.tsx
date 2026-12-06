export type PlanTier = 'free' | 'monthly' | 'quarterly' | 'yearly'

/**
 * Progressive Empirica emblem icons for the 4 room subscription cards:
 * - free: classic Empirica hexagonal sparkle gem
 * - monthly: gem with outer halo ring & corner accent bevel
 * - quarterly: faceted gem with orbital rays & twin companion stars
 * - yearly: full crowned IGCSE constellation emblem
 */
export default function PlanIcon({
  tier,
  size = 44,
}: {
  tier: PlanTier
  size?: number
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Tier 4 outer aura & crown rays */}
      {tier === 'yearly' && (
        <g>
          <circle
            cx="60"
            cy="60"
            r="54"
            fill="var(--color-accent)"
            opacity="0.1"
          />
          <circle
            cx="60"
            cy="60"
            r="50"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.5"
            strokeDasharray="6 6"
            opacity="0.65"
          />
          {/* Top crown tri-stars */}
          <path
            d="M60 1 L62 6.5 L67.5 8.5 L62 10.5 L60 16 L58 10.5 L52.5 8.5 L58 6.5 Z"
            fill="var(--color-accent)"
          />
          <circle cx="32" cy="17" r="2.8" fill="var(--color-accent)" opacity="0.85" />
          <circle cx="88" cy="17" r="2.8" fill="var(--color-accent)" opacity="0.85" />
          <circle cx="15" cy="60" r="2.5" fill="var(--color-accent)" opacity="0.7" />
          <circle cx="105" cy="60" r="2.5" fill="var(--color-accent)" opacity="0.7" />
        </g>
      )}

      {/* Tier 3 & 4 orbital frame + facet spokes */}
      {(tier === 'quarterly' || tier === 'yearly') && (
        <g>
          <polygon
            points="60,12 101,36 101,84 60,108 19,84 19,36"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={tier === 'yearly' ? '3' : '2.5'}
            opacity="0.75"
          />
          <line x1="60" y1="6" x2="60" y2="18" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
          <line x1="60" y1="102" x2="60" y2="114" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
          <circle cx="96" cy="24" r="3" fill="var(--color-accent)" opacity="0.85" />
          <circle cx="24" cy="96" r="3" fill="var(--color-accent)" opacity="0.85" />
        </g>
      )}

      {/* Tier 2 subtle geometric outer ring & accent dots */}
      {tier === 'monthly' && (
        <g>
          <polygon
            points="60,10 103,35 103,85 60,110 17,85 17,35"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.4"
            opacity="0.55"
          />
          <circle cx="88" cy="22" r="2.6" fill="var(--color-accent)" opacity="0.8" />
          <circle cx="32" cy="98" r="2.6" fill="var(--color-accent)" opacity="0.8" />
        </g>
      )}

      {/* Core Empirica hexagonal gem (progressive scale so higher tiers retain rich detail) */}
      <g
        transform={
          tier === 'free'
            ? 'translate(0 0) scale(1)'
            : tier === 'monthly'
              ? 'translate(10 10) scale(0.833)'
              : tier === 'quarterly'
                ? 'translate(14 14) scale(0.766)'
                : 'translate(17 17) scale(0.716)'
        }
      >
        <polygon points="60,6 106,33 106,87 60,114 14,87 14,33" fill="var(--color-accent)" />
        <polygon points="60,6 106,33 60,60 14,33" fill="#fff" opacity=".28" />
        <polygon points="14,33 60,60 60,114 14,87" fill="#000" opacity=".14" />
        {(tier === 'quarterly' || tier === 'yearly') && (
          <polygon
            points="60,20 94,40 94,80 60,100 26,80 26,40"
            fill="none"
            stroke="var(--color-bg)"
            strokeWidth="2.5"
            opacity="0.4"
          />
        )}
        <g transform="translate(60 60)">
          <path
            transform="translate(-24 -24) scale(2)"
            fill="var(--color-bg)"
            d="M12 0C12.9 6.6 17.4 11.1 24 12C17.4 12.9 12.9 17.4 12 24C11.1 17.4 6.6 12.9 0 12C6.6 11.1 11.1 6.6 12 0Z"
          />
          {tier === 'yearly' && (
            <circle cx="0" cy="0" r="4.5" fill="var(--color-accent)" />
          )}
        </g>
      </g>
    </svg>
  )
}
