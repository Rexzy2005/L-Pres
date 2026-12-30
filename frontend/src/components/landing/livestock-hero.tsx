"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, MapPin, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./livestock-hero.css";

const slides = [
  {
    id: "livestock", src: "/images/hero/herd.webp", position: "98%", label: "Livestock management",
    title: "Know your herd.", accent: "At a glance.", detail: "Keep farm records, report illness and reach your local field team with L-PRES.",
  },
  {
    id: "records", src: "/images/hero/records.webp", position: "97%", label: "Farm records",
    title: "Keep better", accent: "farm records.", detail: "Record births, feeding, expenses and sales as they happen on your farm.",
  },
  {
    id: "communication", src: "/images/hero/communication.webp", position: "94%", label: "Farmer support",
    title: "Ask for help.", accent: "Stay in touch.", detail: "Message your extension worker, request a farm visit and follow up on your case.",
  },
  {
    id: "tracking", src: "/images/hero/collar.webp", position: "80%", label: "Animal tracking",
    title: "Track your", accent: "livestock.", detail: "See the last location sent by a supported tracker or report a missing animal.",
  },
  {
    id: "reporting", src: "/images/hero/health.webp", position: "91%", label: "Illness reporting",
    title: "Spot signs of", accent: "illness early.", detail: "Tell the veterinary team what you’ve noticed and follow their advice in the app.",
  },
  {
    id: "outbreak", src: "/images/hero/outbreak.webp", position: "83%", label: "Early Disease Alerts",
    title: "Local alerts.", accent: "Safer herds.",
    detail: "Check the app for confirmed outbreaks near your farm and steps to protect your animals.",
  },
] as const;

const duration = 7000;
const wrap = (n: number) => (n + slides.length) % slides.length;

type PhotoStatus = "loaded" | "failed";

export function LivestockHero() {
  const hero = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const [photos, setPhotos] = useState<Partial<Record<number, PhotoStatus>>>({});
  const story = slides[active];
  const playing = !paused && visible && pageVisible;

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const respectMotion = () => { if (motion.matches) setPaused(true); };
    respectMotion();
    motion.addEventListener("change", respectMotion);
    const check = () => setPageVisible(!document.hidden);
    check();
    document.addEventListener("visibilitychange", check);
    const observer = typeof IntersectionObserver === "undefined" ? null
      : new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (hero.current) observer?.observe(hero.current);
    return () => {
      motion.removeEventListener("change", respectMotion);
      document.removeEventListener("visibilitychange", check);
      observer?.disconnect();
    };
  }, []);

  // Do not rotate onto an unloaded photograph on slow connections. A reader
  // can still choose any story even when their device cannot load its photo.
  useEffect(() => {
    if (!playing) return;
    const next = slides.map((_, i) => wrap(active + i + 1))
      .find(i => i !== active && photos[i] === "loaded");
    if (next === undefined) return;
    const timer = window.setTimeout(() => setActive(next), duration);
    return () => window.clearTimeout(timer);
  }, [active, playing, photos]);

  function select(index: number) {
    setPaused(true);
    setActive(index);
    setAnnouncement(slides[index].label);
  }

  function togglePlayback() {
    setPaused(!paused);
    setAnnouncement(paused ? "Slideshow playing" : "Slideshow paused");
  }

  return (
    <section ref={hero} className="field-hero" aria-label="L-PRES product highlights"
      aria-roledescription="carousel" data-story={story.id}
      onFocus={event => {
        // Stop on keyboard entry. A pointer click on Pause must not toggle it back on.
        if (event.target.matches(":focus-visible") && !event.currentTarget.contains(event.relatedTarget)) {
          setPaused(true);
        }
      }}>
      <div className="field-hero-media" aria-hidden="true">
        {slides.map((slide, i) => (
          <div key={slide.id} className="field-hero-frame" data-active={active === i}
            style={{ "--hero-position": slide.position } as CSSProperties}>
            <Image fill priority={i === 0} loading={i === 0 ? undefined : "lazy"}
              unoptimized src={slide.src} alt="" sizes="100vw" hidden={photos[i] === "failed"}
              onLoad={() => setPhotos(old => ({ ...old, [i]: "loaded" }))}
              onError={() => setPhotos(old => ({ ...old, [i]: "failed" }))} />
          </div>
        ))}
      </div>
      <div className="field-hero-inner site-wrap">
        <div className="field-hero-copy">
          <div className="field-hero-story" key={story.id}>
            <p className="site-label">{story.label}</p>
            <h1 id="landing-title">{story.title}<br /><em>{story.accent}</em></h1>
            <p className="field-hero-description">{story.detail}</p>
          </div>
          <div className="field-hero-actions">
            <Link href="/register" className="field-hero-cta">
              Create a farmer account <ArrowUpRight size={19} aria-hidden />
            </Link>
            <Link href="#features" className="field-hero-explore">
              Explore ILMS <ArrowDown size={17} aria-hidden />
            </Link>
          </div>
        </div>
        <div className="field-hero-footer">
          <div className="field-hero-controls" role="group" aria-label="Hero slideshow">
            <button type="button" aria-label="Previous slide" onClick={() => select(wrap(active - 1))}>
              <ArrowLeft size={19} aria-hidden />
            </button>
            <button type="button" aria-label={paused ? "Play slideshow" : "Pause slideshow"} onClick={togglePlayback}>
              {paused ? <Play size={15} fill="currentColor" aria-hidden /> : <Pause size={15} fill="currentColor" aria-hidden />}
            </button>
            <button type="button" aria-label="Next slide" onClick={() => select(wrap(active + 1))}>
              <ArrowRight size={19} aria-hidden />
            </button>
          </div>
          <div className="field-hero-picker" role="group" aria-label="Choose a highlight"
            onKeyDown={event => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                const index = wrap(active + (event.key === "ArrowRight" ? 1 : -1));
                select(index);
                event.currentTarget.querySelectorAll("button")[index].focus();
              }
            }}>
            {slides.map((slide, i) => (
              <button type="button" key={slide.id} onClick={() => select(i)} title={slide.label}
                aria-pressed={active === i} aria-label={slide.label} />
            ))}
          </div>
          <span className="field-hero-place"><MapPin size={16} aria-hidden /> Plateau State, Nigeria</span>
          <p className="sr-only" role="status">{announcement}</p>
        </div>
      </div>
    </section>
  );
}
