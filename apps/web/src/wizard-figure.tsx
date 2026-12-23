import { useId } from "react";

/** What Thistlewick is up to. Only his face, hands and staff change; the words beside him carry the meaning. */
export type WizardMood = "greeting" | "thinking" | "casting" | "delighted";

const star = "M0-10 2.9-3.2 10-2.6 4.6 2 6.3 9 0 5.2-6.3 9-4.6 2-10-2.6-2.9-3.2Z";

function Star({ x, y, size = 1, className }: { x: number; y: number; size?: number; className?: string }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}><path className={className} d={star} /></g>;
}

/** Thistlewick, wizard of setup. Drawn here so he loads with the page and never waits on an image. */
export function WizardFigure({ mood, talking = false, mouthOpen = false }: { mood: WizardMood; talking?: boolean; mouthOpen?: boolean }) {
  const id = useId();
  const fill = (name: string) => `url(#${id}${name})`;
  return (
    <svg className="wizard-figure" data-mood={mood} data-talking={talking ? "" : undefined} data-mouth={mouthOpen ? "open" : undefined} viewBox="0 -16 340 436" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}robe`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5b4b9a" /><stop offset=".55" stopColor="#40356f" /><stop offset="1" stopColor="#2a2350" /></linearGradient>
        <linearGradient id={`${id}hat`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7463ba" /><stop offset=".6" stopColor="#4a3d82" /><stop offset="1" stopColor="#322a5f" /></linearGradient>
        <linearGradient id={`${id}beard`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fffdf6" /><stop offset="1" stopColor="#cfd6d8" /></linearGradient>
        <linearGradient id={`${id}wood`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8a5c36" /><stop offset="1" stopColor="#553519" /></linearGradient>
        <radialGradient id={`${id}glow`}><stop offset="0" stopColor="#ffe9a8" stopOpacity=".95" /><stop offset=".35" stopColor="#f2bd63" stopOpacity=".42" /><stop offset="1" stopColor="#f2bd63" stopOpacity="0" /></radialGradient>
        <radialGradient id={`${id}aura`}><stop offset="0" stopColor="#8d7ad8" stopOpacity=".42" /><stop offset="1" stopColor="#8d7ad8" stopOpacity="0" /></radialGradient>
      </defs>

      <ellipse cx="166" cy="230" rx="166" ry="186" fill={fill("aura")} />
      <ellipse className="wizard-shadow" cx="164" cy="402" rx="104" ry="11" fill="#000" opacity=".34" />

      <g className="wizard-body">
        {/* Robe */}
        <path d="M164 214c-44 0-66 30-76 74-8 36-16 72-24 104 30 12 170 12 204 0-8-32-18-68-26-104-10-44-34-74-78-74Z" fill={fill("robe")} />
        <path d="M66 382c30 11 168 11 200 0l3 12c-34 12-176 12-206 0Z" fill="#e2b765" />
        <path d="M108 268c-8 38-14 80-18 118M222 268c8 38 14 80 20 118" stroke="#251e48" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".6" />
        <g fill="#f0cf86"><Star x={106} y={344} size={0.72} /><Star x={232} y={318} size={0.6} /><Star x={214} y={364} size={0.85} /><Star x={128} y={372} size={0.5} /></g>

        {/* The hand that talks */}
        <g className="wizard-wave">
          <path d="M104 250c-26 2-48 18-60 40 8 14 24 20 40 16 14-12 28-22 40-26Z" fill={fill("robe")} />
          <path d="M44 290c8 14 24 20 40 16l-4 9c-18 4-34-4-42-18Z" fill="#e2b765" />
          <path d="M42 292c-10-4-20-14-22-26-1-5 5-7 8-2l5 8-3-16c-1-6 6-7 8-2l5 14 1-16c0-6 8-6 8 0l1 17 5-10c3-5 9-2 7 3-3 11-8 25-13 31Z" fill="#f0b991" stroke="#c98b64" strokeWidth="1.5" strokeLinejoin="round" />
          <g className="wizard-sparks" fill="#ffe2a0"><Star x={14} y={238} size={0.75} /><Star x={46} y={222} size={0.5} /><Star x={70} y={244} size={0.42} /></g>
        </g>

        {/* Staff, topped with a d20 */}
        <g className="wizard-staff">
          <circle className="wizard-orb" cx="284" cy="136" r="66" fill={fill("glow")} />
          <path d="M280 176c-3 74 0 150 5 226h9c-4-76-5-152-3-226Z" fill={fill("wood")} />
          <path d="M262 150c0 20 10 32 23 34 14-2 25-14 26-34M273 168l11 12 13-12" stroke={fill("wood")} strokeWidth="7" strokeLinecap="round" fill="none" />
          <g stroke="#7a4a12" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M285 104l27 16v31l-27 16-27-16v-31Z" fill="#f4c56a" />
            <path d="M285 118l17 29h-34Z" fill="#ffe6a6" />
            <path d="M285 104v14l-27 2M285 118l27 2M302 147l10 4M268 147l-10 4M268 147l17 20 17-20M258 120l10 27M312 120l-10 27" fill="none" />
          </g>
          <text x="285" y="142" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6b3f0e" fontFamily="var(--font-sans)">20</text>
        </g>
        <path d="M226 252c22 2 42 12 54 30-6 18-22 26-40 22-10-12-22-20-32-24Z" fill={fill("robe")} />
        <path d="M280 282c-6 18-22 26-40 22l5 9c18 3 34-6 42-22Z" fill="#e2b765" />
        <path d="M272 284c0-10 8-15 17-14 9 0 14 6 13 14-1 9-7 15-15 15s-15-6-15-15Z" fill="#f0b991" stroke="#c98b64" strokeWidth="1.5" />
        <path d="M276 281h23M277 288h21" stroke="#c98b64" strokeWidth="1.4" strokeLinecap="round" />

        <g className="wizard-head">
          {/* Hair, ears and face */}
          <path d="M106 176c-10 24-6 50 8 64l100 0c14-14 18-40 8-64Z" fill="#dfe4e4" />
          <ellipse cx="106" cy="190" rx="10" ry="14" fill="#e8ab83" /><ellipse cx="222" cy="190" rx="10" ry="14" fill="#e8ab83" />
          <path d="M110 172c0-20 22-30 54-30s54 10 54 30c0 40-20 66-54 66s-54-26-54-66Z" fill="#f4c39d" />
          <ellipse cx="130" cy="206" rx="13" ry="9" fill="#e88f73" opacity=".5" /><ellipse cx="198" cy="206" rx="13" ry="9" fill="#e88f73" opacity=".5" />

          <g className="wizard-eyes-open">
            <ellipse cx="143" cy="188" rx="10" ry="11.5" fill="#fffdf8" /><ellipse cx="185" cy="188" rx="10" ry="11.5" fill="#fffdf8" />
            <g className="wizard-pupils">
              <circle cx="145" cy="189" r="5.8" fill="#2d5f63" /><circle cx="187" cy="189" r="5.8" fill="#2d5f63" />
              <circle cx="145" cy="189" r="3" fill="#10211f" /><circle cx="187" cy="189" r="3" fill="#10211f" />
              <circle cx="147" cy="186" r="1.8" fill="#fff" /><circle cx="189" cy="186" r="1.8" fill="#fff" />
            </g>
          </g>
          <g className="wizard-eyes-happy" fill="none" stroke="#4b2f22" strokeWidth="4" strokeLinecap="round"><path d="M133 191c4-9 16-9 20 0M175 191c4-9 16-9 20 0" /></g>
          <g fill="none" stroke="#8a5c36" strokeWidth="3"><circle cx="143" cy="189" r="15" /><circle cx="185" cy="189" r="15" /><path d="M158 187c3-3 9-3 12 0" /></g>

          {/* Beard */}
          <path className="wizard-beard" d="M112 206c-10 30-10 62 6 92 12 24 30 46 50 66 6-6 4-14 2-22 22-16 36-38 42-64 6-24 8-48 4-72-14 12-30 16-52 16s-38-4-52-16Z" fill={fill("beard")} />
          <path d="M132 240c-2 28 4 54 18 78M164 246c0 34 2 62 4 92M196 240c2 26-4 52-14 72" stroke="#b3bdc1" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".75" />
          <path className="wizard-mouth" d="M150 229c8 10 20 10 28 0-8-3-20-3-28 0Z" fill="#8f3f36" />
          <g className="wizard-mouth-open"><path d="M148 226c2 24 30 24 32 0Z" fill="#6e2a27" /><path d="M155 240c5-5 13-5 18 0-5 5-13 5-18 0Z" fill="#d9776a" /></g>
          <path d="M164 214c-10-8-26-6-40 6-8 7-18 8-26 4 6 14 24 20 40 14 12-4 20-10 26-16 6 6 14 12 26 16 16 6 34 0 40-14-8 4-18 3-26-4-14-12-30-14-40-6Z" fill="#fffdf6" stroke="#cdd4d6" strokeWidth="1.5" />
          <path d="M164 186c10 6 16 16 15 25-1 8-7 12-15 12s-14-4-15-12c-1-9 5-19 15-25Z" fill="#eda27e" /><ellipse cx="159" cy="208" rx="4" ry="5" fill="#fbd3bb" opacity=".8" />

          <g className="wizard-brows" fill="#f7f6ee" stroke="#cdd4d6" strokeWidth="1.2" strokeLinejoin="round">
            <path className="wizard-brow-left" d="M158 170c-10-9-24-9-36 0-3 3-7 4-11 3 7 8 17 8 25 5 9-3 16-3 22-1 4-1 4-4 0-7Z" />
            <path className="wizard-brow-right" d="M170 170c10-9 24-9 36 0 3 3 7 4 11 3-7 8-17 8-25 5-9-3-16-3-22-1-4-1-4-4 0-7Z" />
          </g>

          {/* Hat */}
          <g className="wizard-hat" transform="translate(0 -21)">
            <path d="M104 150c10-44 26-84 58-116 14-14 34-22 58-18 12 2 18 12 12 20-6 6-16 4-22 0-10-4-18 2-18 12 14 32 26 66 32 102-34 16-86 16-120 0Z" fill={fill("hat")} />
            <path d="M192 48c-8 10-18 16-30 18M200 74c-12 12-28 18-48 20" stroke="#2a2350" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".55" />
            <circle cx="228" cy="30" r="9" fill="#f4c56a" stroke="#b97f2b" strokeWidth="1.5" />
            <path d="M107 138c34 15 80 15 115-1l3 17c-36 17-86 17-121 1Z" fill="#e2b765" />
            <rect x="152" y="143" width="26" height="21" rx="4" fill="#fff0c4" stroke="#9a6a22" strokeWidth="2.5" /><rect x="159" y="149" width="12" height="9" rx="2" fill="#9a6a22" />
            <path d="M62 160c14-12 34-14 46-9 34 14 78 14 112 0 14-5 34-3 48 10-20 22-62 28-104 28S82 182 62 160Z" fill={fill("hat")} transform="translate(0 -4)" />
            <path d="M62 156c22 20 62 26 102 26s82-5 104-25" stroke="#f0cf86" strokeWidth="2.5" fill="none" opacity=".8" />
            <g fill="#ffe2a0"><Star x={150} y={114} size={1.05} className="wizard-twinkle" /><Star x={188} y={102} size={0.62} className="wizard-twinkle" /><Star x={170} y={66} size={0.7} className="wizard-twinkle" /><Star x={128} y={132} size={0.45} className="wizard-twinkle" /></g>
          </g>
        </g>
      </g>

      <g className="wizard-burst" fill="#ffe2a0">
        <Star x={322} y={76} size={0.9} /><Star x={246} y={82} size={0.7} /><Star x={318} y={196} size={0.7} /><Star x={26} y={150} size={0.9} /><Star x={58} y={84} size={0.65} /><Star x={296} y={42} size={0.55} />
      </g>
    </svg>
  );
}
