import type { CardBack, CardFace, CardSymbol } from "@open-tabletop/core";
import { Crown, Eye, Flame, Gem, KeyRound, Leaf, Moon, Star, Sun, Sword, type LucideIcon } from "lucide-react";
import { memo } from "react";

const symbols: Record<CardSymbol, LucideIcon> = {
  star: Star, moon: Moon, sun: Sun, leaf: Leaf, flame: Flame,
  eye: Eye, key: KeyRound, crown: Crown, sword: Sword, gem: Gem,
};
export const cardSymbols = Object.keys(symbols) as CardSymbol[];

const pip = {
  spades: "M0-10C-2-6-9-2-9 2A5 5 0 0 0-1 6Q-1 8-4 10H4Q1 8 1 6A5 5 0 0 0 9 2C9-2 2-6 0-10Z",
  hearts: "M0 10C-3 6-10 1-10-4C-10-11-2-11 0-6C2-11 10-11 10-4C10 1 3 6 0 10Z",
  diamonds: "M0-11 8 0 0 11-8 0Z",
  clubs: "M-2-1A5.5 5.5 0 1 1 2-1A5 5 0 1 1 2 5Q1 8 4 10H-4Q-1 8-2 5A5 5 0 1 1-2-1Z",
};
type Suit = keyof typeof pip;
type Point = [number, number];

function pipPositions(count: number): Point[] {
  if (count <= 3) return count === 3 ? [[50, 28], [50, 70], [50, 112]] : [[50, 28], [50, 112]];
  const rows = count < 6 ? [28, 112] : count < 9 ? [28, 70, 112] : [28, 56, 84, 112];
  const points = rows.flatMap((y): Point[] => [[29, y], [71, y]]);
  if (count === 5 || count === 9) points.push([50, 70]);
  if (count === 7 || count === 8 || count === 10) points.push([50, count === 10 ? 42 : 49]);
  if (count === 8 || count === 10) points.push([50, count === 10 ? 98 : 91]);
  return points;
}

function star(cx: number, cy: number, rays: number, r: number, inner: number) {
  const points = Array.from({ length: rays * 2 }, (_, i) => {
    const a = Math.PI * i / rays;
    const arm = i % 2 ? inner : r;
    return [(cx + arm * Math.sin(a)).toFixed(1), (cy - arm * Math.cos(a)).toFixed(1)].join(",");
  });
  return "M" + points.join("L") + "Z";
}

const compass = star(50, 70, 8, 35, 8);
const glint = star(0, 0, 4, 4, 1.25);

function Engraving() {
  return <g stroke="currentColor" strokeWidth="0.85" fill="none">
    <rect x="5" y="5" width="90" height="130" rx="4" />
    <path d="M8 17 17 8H83L92 17V123L83 132H17L8 123ZM8 39 50 8 92 39M8 101 50 132 92 101" opacity=".75" />
    <path d="M8 70 50 13 92 70 50 127ZM8 70 50 30 92 70 50 110Z" />
    <circle cx="50" cy="70" r="38" strokeDasharray="0.5 3.22" strokeWidth="2.5" />
    <circle cx="50" cy="70" r="34" />
    <circle cx="50" cy="70" r="28" opacity=".75" />
    <path d={compass} transform="rotate(22.5 50 70)" fill="currentColor" fillOpacity=".22" />
    <path d={compass} fill="var(--card-pigment)" />
    <path d={star(50, 70, 4, 29, 5)} fill="currentColor" />
    <circle cx="50" cy="70" r="7" fill="var(--card-pigment)" />
    <g fill="currentColor">
      <circle cx="50" cy="70" r="3.5" />
      {["14 17", "86 17", "14 123", "86 123", "50 23", "50 117"].map((point) =>
        <path key={point} d={glint} transform={`translate(${point})`} />)}
    </g>
  </g>;
}

/** Each court figure is engraved twice so that either player can read the card. */
function Court({ rank, suit }: { rank: "J" | "Q" | "K"; suit: Suit }) {
  return <g stroke="var(--card-ink)" strokeWidth="1" strokeLinejoin="round">
    <path d="M21 70 29 54 44 48 56 48 76 56 79 70Z" fill="var(--card-blue)" />
    <path d="M23 70 33 55 45 51 72 70Z" fill="var(--card-garnet)" />
    <path d="M25 70 36 52 42 51 32 70ZM45 48 54 48 76 70 67 70Z" fill="var(--card-gold)" />
    <path d="M30 47 35 26Q51 14 65 30L66 52 55 48 48 56Z" fill={rank === "Q" ? "var(--card-gold)" : "var(--card-ink)"} />
    <path d="M40 27Q52 21 60 30L59 37 63 42 59 43Q58 51 52 51L43 48 41 43Q35 41 38 37L41 38Z" fill="var(--card-stock)" />
    <path d="M51 35Q54 33 57 35M53 37H55M52 46H56" fill="none" strokeLinecap="round" />
    {rank === "J" ? <>
      <path d="M32 32Q37 14 56 23L68 28 40 34Z" fill="var(--card-garnet)" />
      <path d="M39 30Q16 22 27 10Q38 12 39 30Z" fill="var(--card-gold)" />
    </> : <>
      <path d="M34 30 30 15 42 22 49 10 56 22 67 15 62 30Z" fill="var(--card-gold)" />
      <path d="M49 17 53 23 49 28 45 23Z" fill="var(--card-garnet)" />
      <path d="M34 27H62" />
      {rank === "K" && <path d="M41 38Q46 45 53 43L59 45 55 55 50 59 42 52Z" fill="var(--card-ink)" />}
    </>}
    {rank === "Q" ? <g>
      <path d="M69 66Q64 49 74 40" fill="none" />
      <path d={star(74, 39, 7, 7, 4)} fill="var(--card-garnet)" />
      <circle cx="74" cy="39" r="2" fill="var(--card-gold)" />
    </g> : <g>
      <path d="M72 58V34L75 26 78 34V58Z" fill="var(--card-stock)" />
      <path d="M67 58H82V61H77V70H73V61H67Z" fill="var(--card-gold)" />
    </g>}
    <path d={pip[suit]} transform="translate(45 63) scale(.55)" fill="var(--card-stock)" />
  </g>;
}

function Joker() {
  return <>
    <g stroke="var(--card-ink)" strokeWidth="1.25" strokeLinejoin="round">
      <path d="M28 95 16 74 42 81 51 65 60 81 83 73 73 97 51 108Z" fill="var(--card-gold)" />
      <path d="M30 57Q48 43 71 57L64 84 51 96 38 84Z" fill="var(--card-stock)" />
      <path d="M24 57Q10 25 50 41Q88 25 80 61Q72 49 68 65Q49 55 32 65Q33 53 24 57Z" fill="currentColor" />
      <path d="M39 58Q33 22 64 28Q51 33 57 58Z" fill="var(--card-gold)" />
      <path d="M30 64Q51 73 71 64L62 76 51 71 39 76Z" fill="var(--card-ink)" />
      <path d="M42 80Q51 88 60 80" fill="none" />
      <circle cx="23" cy="58" r="4" fill="var(--card-gold)" />
      <circle cx="80" cy="61" r="4" fill="var(--card-gold)" />
      <circle cx="65" cy="28" r="4" fill="currentColor" />
    </g>
    <text x="50" y="125" textAnchor="middle" fill="currentColor" fontSize="15" letterSpacing="2" fontWeight="700">JOKER</text>
  </>;
}

function PlayingFace({ rank, suit }: Extract<CardFace, { suit: string }>) {
  return <g fill="currentColor" color={suit === "hearts" || suit === "diamonds" || rank === "Red" ? "var(--card-garnet)" : "var(--card-ink)"}>
    {[0, 180].map((angle) => <g key={angle} transform={`rotate(${angle} 50 70)`}>
      <text x="11" y="20" fontSize={rank === "10" ? "16" : "21"} fontWeight="750" textAnchor="middle">{suit === "joker" ? "★" : rank}</text>
      {suit !== "joker" && <path d={pip[suit]} transform="translate(11 29) scale(.62)" />}
      {suit !== "joker" && (rank === "K" || rank === "Q" || rank === "J") && <Court rank={rank} suit={suit} />}
    </g>)}
    {suit === "joker" ? <Joker /> : rank === "A" ? <>
      <path d={star(50, 70, 16, 41, 21)} fill="var(--card-gold)" opacity=".45" />
      <path d={pip[suit]} transform="translate(50 70) scale(2.9)" />
      <path d={glint} transform="translate(50 70) scale(2)" fill="var(--card-stock)" />
    </> : Number(rank) > 1 && pipPositions(Number(rank)).map(([x, y]) =>
      <path key={x + "-" + y} d={pip[suit]} transform={`translate(${x} ${y}) scale(${y > 70 ? "-1" : "1"})`} />)}
  </g>;
}

function CustomFace({ symbol }: { symbol: CardSymbol }) {
  const Icon = symbols[symbol];
  return <g color="var(--card-pigment)" fill="none">
    <rect x="5" y="5" width="90" height="130" rx="4" stroke="var(--card-gold)" strokeWidth="1.5" />
    <path d={star(50, 46, 12, 39, 21)} fill="var(--card-gold)" opacity=".65" />
    <circle cx="50" cy="46" r="27" fill="currentColor" />
    <circle cx="50" cy="46" r="23" stroke="var(--card-foil)" strokeWidth="1.5" />
    <Icon x={35} y={31} size={30} strokeWidth={1.6} color="var(--card-foil)" />
    <path d="M20 125H80" stroke="var(--card-gold)" />
  </g>;
}

export const CardArt = memo(function CardArt({ back, face }: { back: CardBack; face?: CardFace }) {
  return <span className="card-art" data-back={back} data-side={face ? "face" : "back"} aria-hidden="true">
    <svg viewBox="0 0 100 140" focusable="false">
      {!face ? <Engraving /> : "symbol" in face ? <CustomFace symbol={face.symbol} /> : <PlayingFace {...face} />}
    </svg>
    {face && "symbol" in face && <span className="card-art-name"><span>{face.name}</span></span>}
  </span>;
});
