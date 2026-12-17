import type { SceneWeather } from "@open-tabletop/core";
import { memo, useEffect, useRef } from "react";
import "./scene-atmosphere.css";

/** Weather follows the map's aspect ratio. Zoom, device pixel ratio and enormous
 * source maps never multiply the cost of each particle or canvas allocation. */
export function weatherSurfaceSize(width: number, height: number, preview = false) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { width: 1, height: 1 };
  const scale = Math.min((preview ? 540 : 1360) / Math.max(width, height), Math.sqrt((preview ? 120_000 : 960_000) / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

function randomSequence(seed: number) {
  let value = seed;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

const tau = Math.PI * 2;
const wrap = (value: number) => value - Math.floor(value);
const random = randomSequence(149);
// Stable positions, speeds and phases make a still weather frame repeatable and
// let intensity changes add particles without scattering the existing ones.
const drops = Array.from({ length: 600 }, () => ({
  x: random(), y: random(), speed: 0.72 + random() * 0.55, phase: tau * random()
}));

function createSprite(owner: Document, mist: boolean) {
  const sprite = owner.createElement("canvas");
  sprite.width = mist ? 320 : 32;
  sprite.height = mist ? 168 : 32;
  const c = sprite.getContext("2d");
  if (!c) return;
  if (!mist) {
    const gradient = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, "#fffcd3");
    gradient.addColorStop(0.12, "#ffe180");
    gradient.addColorStop(0.28, "#ff983ac9");
    gradient.addColorStop(0.6, "#ff49073d");
    gradient.addColorStop(1, "#ff490700");
    c.fillStyle = gradient;
    c.fillRect(0, 0, 32, 32);
  } else {
    const noise = randomSequence(175);
    for (let i = 0; i < 106; i++) {
      const x = 60 + noise() * 200;
      const y = 61 + noise() * 46;
      const radius = 9 + noise() * 51;
      const gradient = c.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, "#e5f0fb45");
      gradient.addColorStop(0.58, "#bcd7ed23");
      gradient.addColorStop(1, "#bfd6ea00");
      c.fillStyle = gradient;
      c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  }
  return sprite;
}

/** Paint only the atmosphere. Never read back or rasterize the underlying map,
 * lighting, fog or tokens to animate it. All times are in seconds. */
export function weatherPainter(c: CanvasRenderingContext2D, kind: SceneWeather["kind"]) {
  const { width, height, ownerDocument } = c.canvas;
  const unit = Math.max(0.45, Math.sqrt(width * height) / 880);
  const sprite = kind === "mist" || kind === "embers" ? createSprite(ownerDocument, kind === "mist") : undefined;
  const storm = kind === "storm";
  const snow = kind === "snow";
  const wash = { mist: "#a6c9d5", rain: "#274878", storm: "#091836", snow: "#c9e4fc", embers: "#92341a" }[kind];
  return (time: number, intensity: number) => {
    const strength = Math.min(1, Math.max(0.01, intensity / 100));
    const opacity = 0.35 + 0.65 * strength;
    c.clearRect(0, 0, width, height);
    c.globalAlpha = strength * (storm ? 0.39 : 0.15);
    c.fillStyle = wash;
    c.fillRect(0, 0, width, height);
    if (kind === "mist" && sprite) {
      for (let i = 0; i < 22; i++) {
        const p = drops[i]!;
        const size = width * (0.58 + p.speed * 0.3);
        const x = wrap(p.x + time * 0.017 * p.speed) * (width + size) - size;
        const y = (p.y + Math.sin(time * 0.13 + p.phase) * 0.055 - 0.25) * height;
        c.globalAlpha = (0.025 + strength * 0.25) * p.speed;
        c.drawImage(sprite, x, y, size, height * 0.52);
      }
    } else if (kind === "embers" && sprite) {
      for (let i = 0; i < 12 + strength * 140; i++) {
        const p = drops[i]!;
        const age = wrap(p.y + time * 0.14 * p.speed);
        const x = wrap(p.x + age * 0.085 + Math.sin(time * p.speed * 1.8 + p.phase) * 0.017) * width;
        const y = (1 - age) * height;
        const radius = (4 + p.speed * 5) * unit;
        c.globalAlpha = Math.sin(age * Math.PI) * opacity;
        c.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
      }
    } else if (snow || storm || kind === "rain") {
      const gust = (storm ? 0.48 : 0.17) + 0.065 * Math.sin(time * 0.76);
      const density = snow ? 115 : storm ? 198 : 142;
      c.fillStyle = "#f6fdff";
      c.strokeStyle = storm ? "#c6e6ff" : "#c2edff";
      for (let layer = 0; layer < 3; layer++) {
        const depth = 0.65 + layer * 0.26;
        const speed = depth * (snow ? 0.068 : storm ? 1.23 : 0.92);
        c.lineWidth = unit * depth * (storm ? 1.7 : 1.28);
        c.globalAlpha = opacity * depth * (snow ? 0.8 : 0.53);
        c.beginPath();
        for (let i = 0; i < 2 + density * strength; i++) {
          const p = drops[i + layer * 200]!;
          const distance = time * speed * p.speed;
          const y = wrap(p.y + distance) * height;
          if (snow) {
            const x = wrap(p.x - distance * 0.31 + Math.sin(time * p.speed + p.phase) * 0.024) * width;
            const radius = unit * depth * p.speed * 2.55;
            c.moveTo(x + radius, y);
            c.arc(x, y, radius, 0, tau);
          } else {
            const x = wrap(p.x - distance * (storm ? 0.32 : 0.11) + Math.cos(time * 0.76) * 0.036) * width;
            const length = depth * unit * (storm ? 30 : 19) * p.speed;
            c.moveTo(x, y);
            c.lineTo(x - length * gust, y + length);
          }
        }
        if (snow) c.fill();
        else c.stroke();
      }
      if (!snow) {
        c.lineWidth = unit;
        for (let i = 0; i < (storm ? 45 : 32) * strength; i++) {
          const p = drops[540 + i]!;
          const clock = time * 1.6 * p.speed + p.phase;
          const age = wrap(clock);
          const radius = (0.6 + age * 6) * unit;
          c.globalAlpha = (1 - age) * opacity * 0.72;
          c.beginPath();
          c.ellipse(wrap(p.x + Math.floor(clock) * 0.39) * width, p.y * height, radius, radius * 0.49, 0, 0, tau);
          c.stroke();
        }
      }
    }
    c.globalAlpha = 1;
  };
}

interface WeatherLayerProps extends SceneWeather {
  width: number;
  height: number;
  paused: boolean;
  preview?: boolean;
}

export const SceneWeatherLayer = memo(function SceneWeatherLayer({ kind, intensity, width, height, paused, preview }: WeatherLayerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(0);
  const surface = weatherSurfaceSize(width, height, preview);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const paint = weatherPainter(context, kind);
    paint(elapsed.current, intensity);
    if (paused) return;
    let frame = 0;
    let previous = performance.now();
    const interval = 1000 / 24;
    function tick(now: number) {
      const delta = now - previous;
      if (delta >= interval) {
        elapsed.current += Math.min(delta, 100) / 1000;
        previous = now;
        paint(elapsed.current, intensity);
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [kind, intensity, surface.width, surface.height, paused]);
  return <canvas ref={canvas} className="scene-weather" aria-hidden="true" data-weather={kind} data-intensity={intensity}
    data-map-motion={paused ? "paused" : "playing"} width={surface.width} height={surface.height} />;
});
