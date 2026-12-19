"use client";

import { useEffect, useState } from "react";

/**
 * CRT-monitor boot loader. A drawn retro monitor with a boot/loader log typing
 * inside the screen for ~1s, then dissolves. Click, Escape or scroll dismisses
 * it at once. Plays once per browser session: a sessionStorage flag (read by an
 * inline script in app/layout.tsx before first paint, so keep the key in sync)
 * skips it on reloads and new tabs, and a module flag skips it on SPA
 * navigation. SSR-rendered so it covers first paint with no flash; a CSS
 * fail-safe fades it out on its own if JS never runs. Honors
 * prefers-reduced-motion.
 */
const BOOT_PLAYED_KEY = "mdt:boot-played";
let played = false;

const CODE: { t: string; accent?: boolean }[] = [
  { t: "$ mydevtools boot --env=production", accent: true },
  { t: "" },
  { t: "[boot ] reading config ............ ok" },
  { t: "[db   ] sql · mongo · redis ....... online" },
  { t: "[vault] aes-256 zero-knowledge .... sealed" },
  { t: "[ok   ] all systems nominal" },
  { t: "" },
  { t: "> launching workspace", accent: true },
];
const TOTAL = CODE.reduce((n, l) => n + l.t.length, 0);
const TYPE_MS = 800; // typing spans ~0.8s
const STEP = 2;
const VISIBLE_MS = 1000; // time on screen before the fade begins (+~0.6s fade)

export function MdtBoot() {
  const prefersReduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const [chars, setChars] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [hidden, setHidden] = useState(played);

  useEffect(() => {
    // Already played this session (reload / new tab) or this page load (SPA
    // navigation) → skip entirely.
    // NOTE: `played` is set on COMPLETION, not on mount, so React StrictMode's
    // dev double-mount can't hide the loader early.
    let seen = played;
    try {
      seen ||= sessionStorage.getItem(BOOT_PLAYED_KEY) !== null;
    } catch {
      // storage blocked — play once per load, as before
    }
    if (seen) {
      played = true;
      setHidden(true);
      return;
    }

    // Any click, Escape or scroll attempt dismisses it immediately.
    const DISMISS = ["pointerdown", "wheel", "touchmove", "scroll"] as const;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leave();
    };
    const off = () => {
      DISMISS.forEach((t) => window.removeEventListener(t, leave));
      window.removeEventListener("keydown", onKey);
    };
    function leave() {
      off();
      played = true;
      try {
        sessionStorage.setItem(BOOT_PLAYED_KEY, "1");
      } catch {}
      setLeaving(true);
    }
    DISMISS.forEach((t) => window.addEventListener(t, leave, { passive: true }));
    window.addEventListener("keydown", onKey);

    let id: ReturnType<typeof setInterval> | undefined;
    if (prefersReduced) {
      setChars(TOTAL);
    } else {
      let c = 0;
      const tick = Math.max(8, Math.round(TYPE_MS / (TOTAL / STEP)));
      id = setInterval(() => {
        c += STEP;
        setChars(c);
        if (c >= TOTAL) clearInterval(id);
      }, tick);
    }
    const timer = setTimeout(leave, VISIBLE_MS);
    return () => {
      clearInterval(id);
      clearTimeout(timer);
      off();
    };
  }, [prefersReduced]);

  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setHidden(true), 640);
    return () => clearTimeout(t);
  }, [leaving]);

  if (hidden) return null;

  let offset = 0;

  return (
    <div className={`crt-boot${leaving ? " crt-boot--out" : ""}`} aria-hidden role="presentation">
      <div className="crt">
        <div className="crt__monitor">
          <div className="crt__screen">
            <div className="crt__code crt__flicker">
              {CODE.map((line, i) => {
                const start = offset;
                offset += line.t.length;
                const begun = chars >= start;
                if (!begun) return null;
                const revealed = Math.min(line.t.length, chars - start);
                const active = chars >= start && chars < offset && line.t.length > 0;
                if (line.t.length === 0) return <div className="crt__line" key={i}>&nbsp;</div>;
                return (
                  <div className={`crt__line${line.accent ? " crt__accent" : ""}`} key={i}>
                    {line.t.slice(0, revealed)}
                    {active && <span className="crt__cursor" />}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="crt__brand">
            <span>MYDEVTOOLS · CRT-204</span>
            <span className="crt__led" />
          </div>
        </div>
        <div className="crt__neck" />
        <div className="crt__base" />
      </div>
    </div>
  );
}
