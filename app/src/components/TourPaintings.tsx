import { useId } from 'react'
import { cn } from '../lib/cn'

export type PaintingScene =
  | 'atelier'
  | 'compass'
  | 'scriptorium'
  | 'conservatory'
  | 'treasury'
  | 'library'

/**
 * Framed painterly canvas illustrations for Empirica's onboarding cards & tours.
 * Crafted in warm gouache/studio tones to harmonize with both light and dark Empirica themes.
 */
export default function TourPainting({
  scene,
  className = '',
}: {
  scene: PaintingScene
  className?: string
}) {
  const uid = useId().replace(/:/g, '')
  const skyId = `tp_sky_${scene}_${uid}`
  const glowId = `tp_glow_${scene}_${uid}`

  return (
    <div
      className={cn(
        'border-border/80 bg-bg/70 relative overflow-hidden rounded-xl border shadow-inner',
        className,
      )}
    >
      <svg
        viewBox="0 0 360 126"
        preserveAspectRatio="xMidYMid slice"
        className="block h-full w-full"
        aria-hidden="true"
      >
        <defs>
          {scene === 'atelier' && (
            <>
              <linearGradient id={skyId} x1="0" y1="0" x2="360" y2="126" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#3a281d" />
                <stop offset="55%" stopColor="#6b442b" />
                <stop offset="100%" stopColor="#c9905c" />
              </linearGradient>
              <radialGradient id={glowId} cx="74%" cy="32%" r="48%">
                <stop offset="0%" stopColor="#fde6b8" stopOpacity="0.92" />
                <stop offset="55%" stopColor="#d4a27a" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#3a281d" stopOpacity="0" />
              </radialGradient>
            </>
          )}
          {scene === 'compass' && (
            <>
              <linearGradient id={skyId} x1="0" y1="0" x2="360" y2="126" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1b2432" />
                <stop offset="52%" stopColor="#3c3a47" />
                <stop offset="100%" stopColor="#a86d4c" />
              </linearGradient>
              <radialGradient id={glowId} cx="52%" cy="36%" r="46%">
                <stop offset="0%" stopColor="#fce4b8" stopOpacity="0.88" />
                <stop offset="60%" stopColor="#d4956a" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#1b2432" stopOpacity="0" />
              </radialGradient>
            </>
          )}
          {scene === 'scriptorium' && (
            <>
              <linearGradient id={skyId} x1="0" y1="0" x2="360" y2="126" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2e241c" />
                <stop offset="50%" stopColor="#523f2f" />
                <stop offset="100%" stopColor="#8a6242" />
              </linearGradient>
              <radialGradient id={glowId} cx="32%" cy="38%" r="45%">
                <stop offset="0%" stopColor="#fff0cb" stopOpacity="0.85" />
                <stop offset="58%" stopColor="#d4a27a" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#2e241c" stopOpacity="0" />
              </radialGradient>
            </>
          )}
          {scene === 'conservatory' && (
            <>
              <linearGradient id={skyId} x1="0" y1="0" x2="360" y2="126" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1f2e2b" />
                <stop offset="55%" stopColor="#2f4f48" />
                <stop offset="100%" stopColor="#8d6b47" />
              </linearGradient>
              <radialGradient id={glowId} cx="68%" cy="34%" r="46%">
                <stop offset="0%" stopColor="#fde6b8" stopOpacity="0.85" />
                <stop offset="58%" stopColor="#7db89c" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#1f2e2b" stopOpacity="0" />
              </radialGradient>
            </>
          )}
          {scene === 'treasury' && (
            <>
              <linearGradient id={skyId} x1="0" y1="0" x2="360" y2="126" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#312217" />
                <stop offset="55%" stopColor="#5e3e26" />
                <stop offset="100%" stopColor="#b07948" />
              </linearGradient>
              <radialGradient id={glowId} cx="50%" cy="42%" r="46%">
                <stop offset="0%" stopColor="#fef0c7" stopOpacity="0.9" />
                <stop offset="60%" stopColor="#dca33c" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#312217" stopOpacity="0" />
              </radialGradient>
            </>
          )}
          {scene === 'library' && (
            <>
              <linearGradient id={skyId} x1="0" y1="0" x2="360" y2="126" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#262c22" />
                <stop offset="55%" stopColor="#46583b" />
                <stop offset="100%" stopColor="#c48f5a" />
              </linearGradient>
              <radialGradient id={glowId} cx="76%" cy="28%" r="46%">
                <stop offset="0%" stopColor="#fff2ca" stopOpacity="0.92" />
                <stop offset="60%" stopColor="#b4b97c" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#262c22" stopOpacity="0" />
              </radialGradient>
            </>
          )}
        </defs>

        <rect width="360" height="126" fill={`url(#${skyId})`} />
        <rect width="360" height="126" fill={`url(#${glowId})`} />

        {/* Painterly canvas brushstroke texture lines */}
        <path
          d="M-10 22 Q90 12 180 24 T370 18"
          stroke="#fdfaf5"
          strokeOpacity="0.06"
          strokeWidth="12"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M-10 52 Q120 40 230 56 T375 46"
          stroke="#fdfaf5"
          strokeOpacity="0.05"
          strokeWidth="16"
          fill="none"
          strokeLinecap="round"
        />

        {scene === 'atelier' && (
          <g>
            {/* Atmospheric twilight washes */}
            <path d="M110 24 Q200 10 340 28" stroke="#fde6b8" strokeOpacity="0.16" strokeWidth="10" fill="none" strokeLinecap="round" />
            <path d="M160 44 Q245 34 352 48" stroke="#f5d5a7" strokeOpacity="0.12" strokeWidth="8" fill="none" strokeLinecap="round" />

            {/* Distant misty hills */}
            <path d="M0 84 Q88 54 190 78 T360 62 L360 126 L0 126 Z" fill="#5b3b27" fillOpacity="0.72" />
            <path d="M0 96 Q105 70 215 90 T360 76 L360 126 L0 126 Z" fill="#442d1f" fillOpacity="0.88" />
            <path d="M0 108 Q138 90 250 106 T360 94 L360 126 L0 126 Z" fill="#281a11" fillOpacity="0.96" />

            {/* Cypress & botanical olive silhouettes */}
            <ellipse cx="148" cy="74" rx="7" ry="18" fill="#32261a" fillOpacity="0.88" />
            <ellipse cx="164" cy="80" rx="5.5" ry="13" fill="#3a2c1e" fillOpacity="0.86" />

            {/* Sun disc & warm painterly aura */}
            <circle cx="272" cy="39" r="15" fill="#fbe3b0" fillOpacity="0.92" />
            <circle cx="272" cy="39" r="23" fill="none" stroke="#fbe3b0" strokeOpacity="0.3" strokeWidth="1.5" strokeDasharray="4 4" />

            {/* Classical window stone frame on left (harmonizes behind raised crest) */}
            <path
              d="M22 126 L22 44 Q60 14 98 44 L98 126"
              fill="#1f150e"
              fillOpacity="0.32"
              stroke="#e8c79d"
              strokeOpacity="0.48"
              strokeWidth="2.4"
            />
            <line x1="60" y1="29" x2="60" y2="126" stroke="#e8c79d" strokeOpacity="0.22" strokeWidth="1.2" />

            {/* Illuminated manuscript & feather quill on studio desk */}
            <path d="M168 106 Q198 92 224 103 L233 115 Q200 106 173 116 Z" fill="#f7ebd8" fillOpacity="0.95" />
            <path d="M224 103 Q251 92 278 104 L270 116 Q246 106 233 115 Z" fill="#ebd4b6" fillOpacity="0.94" />
            <line x1="183" y1="106" x2="213" y2="108" stroke="#8a6242" strokeOpacity="0.45" strokeWidth="1.5" />
            <path d="M262 103 Q277 77 302 62 Q290 83 268 104 Z" fill="#f3d6af" fillOpacity="0.9" />

            {/* Guiding celestial stars */}
            <path d="M306 58 L308 64 L314 66 L308 68 L306 74 L304 68 L298 66 L304 64 Z" fill="#fff4d6" />
            <circle cx="210" cy="30" r="1.8" fill="#fef3d8" fillOpacity="0.8" />
            <circle cx="326" cy="32" r="1.5" fill="#fef3d8" fillOpacity="0.7" />
          </g>
        )}

        {scene === 'compass' && (
          <g>
            {/* Layered painted mountain ranges */}
            <path d="M0 102 L72 68 L142 94 L218 58 L296 86 L360 66 L360 126 L0 126 Z" fill="#322c39" fillOpacity="0.85" />
            <path d="M0 112 L96 82 L175 104 L268 78 L360 98 L360 126 L0 126 Z" fill="#211c19" fillOpacity="0.94" />
            {/* Celestial orbital map & brass astrolabe */}
            <circle cx="186" cy="46" r="28" fill="none" stroke="#e9c89d" strokeOpacity="0.55" strokeWidth="1.8" />
            <circle cx="186" cy="46" r="19" fill="none" stroke="#e9c89d" strokeOpacity="0.35" strokeWidth="1.2" strokeDasharray="3 4" />
            <ellipse cx="186" cy="46" rx="34" ry="12" transform="rotate(-18 186 46)" fill="none" stroke="#f5d5a7" strokeOpacity="0.45" strokeWidth="1.4" />
            <path d="M186 24 L189 41 L206 46 L189 51 L186 68 L183 51 L166 46 L183 41 Z" fill="#fde6b8" />
            {/* Constellations */}
            <circle cx="72" cy="30" r="2" fill="#f5d5a7" fillOpacity="0.8" />
            <circle cx="110" cy="44" r="1.6" fill="#f5d5a7" fillOpacity="0.65" />
            <circle cx="290" cy="34" r="2.2" fill="#f5d5a7" fillOpacity="0.85" />
            <circle cx="322" cy="52" r="1.5" fill="#f5d5a7" fillOpacity="0.6" />
          </g>
        )}

        {scene === 'scriptorium' && (
          <g>
            {/* Warm study desk */}
            <rect x="0" y="92" width="360" height="34" fill="#261b13" fillOpacity="0.92" />
            <line x1="0" y1="92" x2="360" y2="92" stroke="#b98b61" strokeOpacity="0.35" strokeWidth="1.5" />
            {/* Bookshelf silhouettes behind */}
            <rect x="24" y="24" width="12" height="68" rx="2" fill="#6b4b34" fillOpacity="0.55" />
            <rect x="39" y="34" width="14" height="58" rx="2" fill="#7c563b" fillOpacity="0.55" />
            <rect x="56" y="20" width="11" height="72" rx="2" fill="#593f2d" fillOpacity="0.55" />
            {/* Open folio & feather quill */}
            <path d="M134 94 Q176 78 214 90 L224 108 Q178 98 140 110 Z" fill="#f8ecda" />
            <path d="M214 90 Q252 76 292 92 L282 110 Q250 98 224 108 Z" fill="#ebd6bc" />
            <line x1="152" y1="93" x2="198" y2="95" stroke="#8a6242" strokeOpacity="0.45" strokeWidth="1.8" />
            <line x1="232" y1="94" x2="274" y2="96" stroke="#8a6242" strokeOpacity="0.45" strokeWidth="1.8" />
            {/* Flowing quill plume */}
            <path d="M250 92 Q266 56 302 36 Q284 64 258 92 Z" fill="#f3d6af" fillOpacity="0.9" />
            {/* Warm candle glow on left */}
            <rect x="92" y="66" width="12" height="26" rx="2" fill="#ead6bd" />
            <path d="M98 51 Q104 59 98 65 Q92 59 98 51 Z" fill="#ffd98e" />
          </g>
        )}

        {scene === 'conservatory' && (
          <g>
            {/* Observatory dome ribs */}
            <path d="M36 126 Q180 -6 324 126" fill="none" stroke="#9ad0b8" strokeOpacity="0.28" strokeWidth="2" />
            <path d="M88 126 Q180 22 272 126" fill="none" stroke="#9ad0b8" strokeOpacity="0.2" strokeWidth="1.5" />
            {/* Painted chalkboard / geometric stage */}
            <rect x="96" y="34" width="168" height="72" rx="8" fill="#182b27" stroke="#c89e72" strokeOpacity="0.6" strokeWidth="2.5" />
            {/* Golden sinusoidal curves & geometric compass drawing on board */}
            <path
              d="M116 74 Q146 46 176 74 T236 66"
              fill="none"
              stroke="#fbe3b0"
              strokeOpacity="0.88"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <polygon points="212,50 232,74 196,78" fill="none" stroke="#7fd1ae" strokeOpacity="0.75" strokeWidth="1.8" />
            <circle cx="142" cy="56" r="10" fill="none" stroke="#d4a27a" strokeOpacity="0.75" strokeWidth="1.6" />
            <path d="M294 26 L296 32 L302 34 L296 36 L294 42 L292 36 L286 34 L292 32 Z" fill="#fbe3b0" />
          </g>
        )}

        {scene === 'treasury' && (
          <g>
            {/* Painted ledger parchment scroll */}
            <rect x="74" y="28" width="212" height="74" rx="10" fill="#f3dfc4" fillOpacity="0.92" />
            <line x1="98" y1="48" x2="210" y2="48" stroke="#8a6242" strokeOpacity="0.45" strokeWidth="2.2" />
            <line x1="98" y1="62" x2="188" y2="62" stroke="#8a6242" strokeOpacity="0.35" strokeWidth="2" />
            <line x1="98" y1="76" x2="202" y2="76" stroke="#8a6242" strokeOpacity="0.35" strokeWidth="2" />
            {/* Embossed bronze Empirica wax seal */}
            <circle cx="242" cy="68" r="22" fill="#9c5c39" />
            <circle cx="242" cy="68" r="17" fill="#c68352" stroke="#fbe3b0" strokeOpacity="0.55" strokeWidth="1.4" />
            <path d="M242 56 L245 65 L254 68 L245 71 L242 80 L239 71 L230 68 L239 65 Z" fill="#fef3d8" />
            {/* Ribbon tails */}
            <path d="M234 86 L226 114 L238 106 L246 116 L248 87 Z" fill="#814426" fillOpacity="0.9" />
          </g>
        )}

        {scene === 'library' && (
          <g>
            {/* Painted rolling hills of knowledge */}
            <path d="M0 98 Q110 68 220 92 T360 74 L360 126 L0 126 Z" fill="#3a4c32" fillOpacity="0.88" />
            <path d="M0 110 Q140 88 260 108 T360 94 L360 126 L0 126 Z" fill="#25301f" fillOpacity="0.96" />
            {/* Illuminated scholar tower / beacon */}
            <path d="M254 90 L262 42 L284 42 L292 90 Z" fill="#f3dfc4" />
            <polygon points="258,42 273,26 288,42" fill="#b36d45" />
            <circle cx="273" cy="36" r="18" fill="#ffe7a6" fillOpacity="0.32" />
            <circle cx="273" cy="36" r="6" fill="#fff6d6" />
            {/* Winding sunlit pathway */}
            <path d="M96 126 Q158 106 208 102 T270 88" fill="none" stroke="#e9c89d" strokeOpacity="0.65" strokeWidth="6" strokeLinecap="round" />
            {/* Warm botanical foliage foreground */}
            <circle cx="48" cy="96" r="16" fill="#59734a" fillOpacity="0.85" />
            <circle cx="70" cy="102" r="12" fill="#445c38" fillOpacity="0.9" />
          </g>
        )}

      </svg>
    </div>
  )
}
