/** Empirica logo — four-point sparkle inside a hexagonal gem. */
export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <polygon points="60,6 106,33 106,87 60,114 14,87 14,33" fill="var(--color-accent)" />
      <polygon points="60,6 106,33 60,60 14,33" fill="#fff" opacity=".28" />
      <polygon points="14,33 60,60 60,114 14,87" fill="#000" opacity=".14" />
      <g transform="translate(60 60)">
        <path
          transform="translate(-24 -24) scale(2)"
          fill="var(--color-bg)"
          d="M12 0C12.9 6.6 17.4 11.1 24 12C17.4 12.9 12.9 17.4 12 24C11.1 17.4 6.6 12.9 0 12C6.6 11.1 11.1 6.6 12 0Z"
        />
      </g>
    </svg>
  )
}
