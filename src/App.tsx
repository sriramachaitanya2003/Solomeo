import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { SolomeoAudio } from './audio/ambientAudio';
import PortalHero from './components/PortalHero';
import {
  ARCHIVE_LOOKS,
  FILM_CHAPTERS,
  GALLERY_HEADLINES,
  type LookItem,
} from './data/solomeoData';
import { SolomeoScene } from './scene/SolomeoScene';

type Stage = 'portal' | 'entering' | 'film' | 'gallery';

function Equalizer({ playing }: { playing: boolean }) {
  return (
    <span className={`eq-bars ${playing ? 'playing' : ''}`} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

export default function App() {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SolomeoScene | null>(null);
  const audioRef = useRef<SolomeoAudio | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrollTargetRef = useRef(0);
  const touchPosRef = useRef<{ x: number; y: number } | null>(null);
  const touchVelYRef = useRef(0);
  const archiveTouchXRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 900);
  }, []);

  const [stage, setStage] = useState<Stage>('portal');
  const [soundOn, setSoundOn] = useState(false);
  const [loadPct, setLoadPct] = useState(8);
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isSalon, setIsSalon] = useState(false);

  const [filmTime, setFilmTime] = useState(0);
  const [filmPct, setFilmPct] = useState(0);

  const [hoverInfo, setHoverInfo] = useState<{ look: LookItem; x: number; y: number } | null>(null);
  const [focusedLook, setFocusedLook] = useState<LookItem | null>(null);
  const [selectedLook, setSelectedLook] = useState<LookItem | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveIdx, setArchiveIdx] = useState(0);

  useEffect(() => {
    audioRef.current = new SolomeoAudio();
    return () => {
      audioRef.current?.dispose();
      if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
    };
  }, []);

  // Build dark museum 3D gallery silently behind the scenes (hidden until video finishes!)
  useEffect(() => {
    if (!canvasRef.current) return;
    const scene = new SolomeoScene(canvasRef.current, {
      onProgress: (done, total) => {
        const pct = Math.min(100, Math.round((done / Math.max(1, total)) * 100));
        setLoadPct(pct);
        if (done >= total) {
          setTimeout(() => setLoaded(true), 260);
        }
      },
      onHoverLook: (look, x, y) => {
        setHoverInfo(look ? { look, x, y } : null);
      },
      onSelectLook: (look) => {
        audioRef.current?.playInspectChime();
        setHoverInfo(null);
        setFocusedLook(look);
        scene.focusLook(look);
      },
      onScrollUpdate: (smoothP, salon) => {
        setProgress(smoothP);
        setIsSalon(salon);
        audioRef.current?.updateSpatial(smoothP, salon);
      },
    });
    sceneRef.current = scene;

    const fallback = setTimeout(() => setLoaded(true), 2400);
    return () => {
      clearTimeout(fallback);
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  const closeFocusedLook = useCallback(() => {
    setFocusedLook(null);
    sceneRef.current?.focusLook(null);
  }, []);

  // Only allow 3D raycast interaction inside the active gallery stage
  useEffect(() => {
    const active = stage === 'gallery' && !archiveOpen && !selectedLook && !focusedLook;
    sceneRef.current?.setInteractive(active);
    if (!active) setHoverInfo(null);
  }, [stage, archiveOpen, selectedLook, focusedLook]);

  /** Smooth click-ENTER -> zoom cleanly straight into the door -> seamless fade into video film (ZERO gallery flash!) */
  const handleEnterPortal = useCallback(() => {
    if (stage !== 'portal') return;
    if (!soundOn && audioRef.current) {
      audioRef.current.enable();
      setSoundOn(true);
    }
    audioRef.current?.playInspectChime();
    setStage('entering');

    // Start playing video softly while zooming in so first frame is ready instantaneously
    const v = videoRef.current;
    if (v) {
      v.currentTime = 0;
      setFilmTime(0);
      setFilmPct(0);
      void v.play().catch(() => {});
    }

    // Silky cross-dissolve directly into the full-bleed film overlay!
    transitionTimerRef.current = window.setTimeout(() => {
      setStage('film');
    }, 950);
  }, [soundOn, stage]);

  /** Smooth fade from video film straight into the dark luxury 3D fashion gallery with gentle arrival glide */
  const enterGallery = useCallback(() => {
    videoRef.current?.pause();
    scrollTargetRef.current = 0;
    sceneRef.current?.triggerSmoothArrival();
    setStage('gallery');
  }, []);

  // Scroll / touch / keyboard controls
  useEffect(() => {
    let lastWheel = 0;

    const onWheel = (e: WheelEvent) => {
      if (selectedLook) return;

      if (archiveOpen) {
        if (Math.abs(e.deltaY) > 16 || Math.abs(e.deltaX) > 16) {
          const now = Date.now();
          if (now - lastWheel > 250) {
            lastWheel = now;
            const dir = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) > 0 ? 1 : -1;
            setArchiveIdx((i) => Math.max(0, Math.min(ARCHIVE_LOOKS.length - 1, i + dir)));
          }
        }
        return;
      }

      if (stage === 'gallery' && !focusedLook) {
        e.preventDefault();
        const next = Math.max(0, Math.min(1, scrollTargetRef.current + e.deltaY * 0.00042));
        scrollTargetRef.current = next;
        sceneRef.current?.setScrollTarget(next);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (archiveOpen) {
        archiveTouchXRef.current = t.clientX;
        return;
      }
      touchPosRef.current = { x: t.clientX, y: t.clientY };
      touchVelYRef.current = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (selectedLook || focusedLook) return;
      const t = e.touches[0];
      if (!t) return;

      // Swipe left/right cleanly through the Lookbook Archive carousel on mobile!
      if (archiveOpen && archiveTouchXRef.current !== null) {
        const dx = t.clientX - archiveTouchXRef.current;
        if (Math.abs(dx) > 48) {
          archiveTouchXRef.current = t.clientX;
          setArchiveIdx((i) => Math.max(0, Math.min(ARCHIVE_LOOKS.length - 1, i + (dx < 0 ? 1 : -1))));
        }
        return;
      }

      if (!touchPosRef.current || stage !== 'gallery') return;
      e.preventDefault();
      const dx = t.clientX - touchPosRef.current.x;
      const dy = touchPosRef.current.y - t.clientY;
      touchPosRef.current = { x: t.clientX, y: t.clientY };

      // Vertical swipe walks forward/backward along the gallery with gentle inertial momentum
      const walkStep = dy * 0.00175;
      touchVelYRef.current = walkStep;
      const next = Math.max(0, Math.min(1, scrollTargetRef.current + walkStep));
      scrollTargetRef.current = next;
      sceneRef.current?.setScrollTarget(next);

      // Horizontal swipe smoothly rotates the camera left/right to inspect walls, racks, coats & models!
      sceneRef.current?.addLookDelta(dx * 0.0048, 0);
    };

    const onTouchEnd = () => {
      archiveTouchXRef.current = null;
      touchPosRef.current = null;
      // Smooth coasting momentum after releasing vertical swipe
      if (stage === 'gallery' && !focusedLook && !archiveOpen && Math.abs(touchVelYRef.current) > 0.002) {
        let v = touchVelYRef.current * 0.85;
        const coast = () => {
          if (Math.abs(v) < 0.0004) return;
          const next = Math.max(0, Math.min(1, scrollTargetRef.current + v));
          scrollTargetRef.current = next;
          sceneRef.current?.setScrollTarget(next);
          v *= 0.88;
          requestAnimationFrame(coast);
        };
        requestAnimationFrame(coast);
      }
      touchVelYRef.current = 0;
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (focusedLook) closeFocusedLook();
        else if (selectedLook) setSelectedLook(null);
        else if (archiveOpen) setArchiveOpen(false);
        return;
      }
      if (archiveOpen && !selectedLook) {
        if (e.key === 'ArrowRight') setArchiveIdx((i) => Math.min(ARCHIVE_LOOKS.length - 1, i + 1));
        if (e.key === 'ArrowLeft') setArchiveIdx((i) => Math.max(0, i - 1));
        return;
      }
      if (stage === 'gallery' && !selectedLook && !focusedLook) {
        if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
          const next = Math.min(1, scrollTargetRef.current + 0.055);
          scrollTargetRef.current = next;
          sceneRef.current?.setScrollTarget(next);
        } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
          const next = Math.max(0, scrollTargetRef.current - 0.055);
          scrollTargetRef.current = next;
          sceneRef.current?.setScrollTarget(next);
        }
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('keydown', onKey);
    };
  }, [stage, archiveOpen, selectedLook, focusedLook, closeFocusedLook]);

  const toggleSound = useCallback(() => {
    const next = audioRef.current?.toggle() ?? false;
    setSoundOn(next);
  }, []);

  const jumpToScroll = useCallback((val: number) => {
    setArchiveOpen(false);
    setSelectedLook(null);
    setFocusedLook(null);
    sceneRef.current?.focusLook(null);
    sceneRef.current?.resetLook();
    videoRef.current?.pause();
    setStage('gallery');
    scrollTargetRef.current = val;
    sceneRef.current?.setScrollTarget(val);
  }, []);

  const activeFilmChapter = useMemo(() => {
    return FILM_CHAPTERS.find((c) => filmTime >= c.start && filmTime < c.end) ?? FILM_CHAPTERS[0];
  }, [filmTime]);

  const activeWing = useMemo(() => {
    for (const h of GALLERY_HEADLINES) {
      if (progress >= h.start && progress <= h.end) {
        const half = (h.end - h.start) / 2;
        const dist = Math.abs(progress - h.peak);
        const opacity = Math.max(0, Math.min(1, 1 - dist / Math.max(0.01, half * 0.9)));
        return { ...h, opacity: opacity * opacity };
      }
    }
    return null;
  }, [progress]);

  const salonOpacity = useMemo(() => {
    if (progress < 0.77 || progress > 0.945) return 0;
    if (progress < 0.83) return (progress - 0.77) / 0.06;
    if (progress > 0.90) return (0.945 - progress) / 0.045;
    return 1;
  }, [progress]);

  const showQuote = stage === 'gallery' && progress >= 0.945 && !archiveOpen;
  const activeLook = ARCHIVE_LOOKS[archiveIdx] ?? ARCHIVE_LOOKS[0];

  return (
    <>
      {/* Dark Dramatic 3D Luxury Fashion Gallery (silky fade-in ONLY after video ends / Skip!) */}
      <div className={`canvas-wrap ${stage === 'gallery' ? 'revealed' : ''}`} ref={canvasRef} />
      <div className="film-grain" />

      {/* Minimal Dark Loading Curtain */}
      <div className={`loader-curtain ${loaded ? 'done' : ''}`}>
        <div className="loader-title">BRUNELLO CUCINELLI</div>
        <div className="loader-bar">
          <div className="loader-bar-fill" style={{ width: `${loadPct}%` }} />
        </div>
      </div>

      {/* Persistent Minimal Dark Gallery Top Navigation */}
      <header className={`top-nav ${(stage === 'gallery' && !focusedLook) || archiveOpen ? 'visible' : ''}`}>
        <nav className="nav-group" aria-label="Gallery navigation">
          <button
            className={`nav-link ${!archiveOpen && !isSalon ? 'active' : ''}`}
            onClick={() => jumpToScroll(0.02)}
          >
            Gallery
          </button>
          <button
            className={`nav-link ${!archiveOpen && isSalon ? 'active' : ''}`}
            onClick={() => jumpToScroll(0.84)}
          >
            Salon
          </button>
        </nav>

        <button
          className="nav-emblem"
          onClick={() => {
            setArchiveOpen(false);
            setSelectedLook(null);
            videoRef.current?.pause();
            setStage('portal');
          }}
          title="Return to entrance"
        >
          <span className="nav-emblem-year">1978</span>
          <span className="nav-emblem-sub">Solomeo</span>
        </button>

        <div className="nav-group">
          <button
            className={`nav-link ${archiveOpen ? 'active' : ''}`}
            onClick={() => setArchiveOpen((v) => !v)}
          >
            {archiveOpen ? 'Close archive' : 'All looks'}
          </button>
        </div>
      </header>

      {/* ==================== ACT 0: CINEMATIC MULTI-LAYER SOLOMEO PORTAL ==================== */}
      <PortalHero
        visible={stage === 'portal' || stage === 'entering'}
        entering={stage === 'entering'}
        soundOn={soundOn}
        onEnter={handleEnterPortal}
        onToggleSound={toggleSound}
      />

      {/* ==================== ACT I: FULL-BLEED VIDEO FILM (IMMEDIATELY AFTER ENTER!) ==================== */}
      <section className={`film-overlay ${stage === 'film' ? 'visible' : ''}`} aria-label="Atelier film">
        <video
          ref={videoRef}
          className="film-video"
          src="/assets/atelier_film.mp4"
          playsInline
          muted
          preload="auto"
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setFilmTime(v.currentTime);
            if (v.duration > 0) setFilmPct((v.currentTime / v.duration) * 100);
          }}
          onEnded={enterGallery}
        />
        <div className="film-scrim" />

        <div className="film-year">{activeFilmChapter.year}</div>

        <div className="film-copy">
          <div className="film-kicker">Chapter {activeFilmChapter.roman} · Solomeo Film</div>
          <h2 className="film-title">{activeFilmChapter.title}</h2>
          <p className="film-caption">{activeFilmChapter.caption}</p>
        </div>

        <div className="film-controls">
          <div className="film-progress-track">
            <div className="film-progress-fill" style={{ width: `${filmPct}%` }} />
          </div>
          <button className="film-skip-btn" onClick={enterGallery}>
            Enter Boutique →
          </button>
        </div>
      </section>

      {/* ==================== ACT II & III: DARK GALLERY HUD ==================== */}
      {stage === 'gallery' && !archiveOpen && !showQuote && !focusedLook && (
        <div className="boutique-hud">
          {activeWing && (
            <div className="wing-banner" style={{ opacity: activeWing.opacity }}>
              <div className="wing-eyebrow">{activeWing.eyebrow}</div>
              <div className="wing-title">{activeWing.title}</div>
              <div className="wing-sub">{activeWing.subtitle}</div>
            </div>
          )}

          {salonOpacity > 0.01 && (
            <div className="salon-card" style={{ opacity: salonOpacity }}>
              <div className="salon-kicker">Private Atelier · Circular Salon</div>
              <h2 className="salon-title">SARTORIA SOLOMEO SALON</h2>
              <p className="salon-body">
                Overlooking the misty golden hills of Umbria, noble cashmere, bespoke tailoring, and hand-finished
                Monili sculpture gather beneath one quiet sky.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Hover label on framed fashion portraits */}
      {hoverInfo && !selectedLook && !focusedLook && !archiveOpen && (
        <div className="hover-pill" style={{ left: hoverInfo.x, top: hoverInfo.y }}>
          <span>Open</span>
        </div>
      )}

      {/* ==================== MONET-STYLE 3D FRAME FOCUS OVERLAY (TRANSPARENT OVER LIVE 3D WALL!) ==================== */}
      {focusedLook && stage === 'gallery' && (
        <div className="focus-hud" role="dialog" aria-modal="true" aria-label={focusedLook.title}>
          <button className="focus-close-bar" onClick={closeFocusedLook} aria-label="Close look view">
            <span className="focus-close-label">Close</span>
            <span className="focus-esc-key">Esc</span>
            <span className="focus-close-circle">
              <X size={16} />
            </span>
          </button>

          {/* Left transparent editorial column over dark Venetian plaster wall */}
          <aside className="focus-col-left">
            <div className="focus-year">{focusedLook.year}</div>
            <h2 className="focus-title">{focusedLook.title}</h2>
            <div className="focus-meta">
              <div>{focusedLook.house}</div>
              <div>{focusedLook.fiber}</div>
              <div>{focusedLook.origin}</div>
            </div>
          </aside>

          {/* Right transparent drop-cap narrative column over dark Venetian plaster wall */}
          <aside className="focus-col-right">
            <p className="focus-story">{focusedLook.story}</p>
            <p className="focus-palette">Palette · {focusedLook.palette}</p>
            <a className="focus-link" href={focusedLook.sourceUrl} target="_blank" rel="noreferrer">
              <span>View house collection</span>
              <ArrowUpRight size={13} />
            </a>
          </aside>

          <div className="focus-hint">Hover the look to step closer</div>
        </div>
      )}

      {/* Bottom floating gallery rail */}
      <footer className={`bottom-rail ${stage === 'gallery' && !archiveOpen && !showQuote && !focusedLook ? 'visible' : ''}`}>
        <div className="rail-pill">
          <span>{isSalon ? 'Drag to look · Salon' : isTouchDevice ? 'Swipe to walk · Look around' : 'Scroll to walk · Drag to look'}</span>
          <span className="rail-track">
            <span className="rail-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
          </span>
        </div>
        <button className="sound-fab" onClick={toggleSound} aria-label="Toggle ambient audio">
          <Equalizer playing={soundOn} />
        </button>
      </footer>

      {/* ==================== ACT IV: DARK 3D LOOKBOOK ARCHIVE ==================== */}
      <section className={`archive-overlay ${archiveOpen ? 'visible' : ''}`} aria-label="House archive">
        <div className="archive-header">
          <div className="archive-meta-left">
            <div className="archive-year">{activeLook.year}</div>
            <div>
              <h2 className="archive-title">{activeLook.title}</h2>
              <p className="archive-sub">
                {activeLook.house} · {activeLook.fiber}
                <br />
                {activeLook.origin}
              </p>
            </div>
          </div>
          <div className="archive-counter">
            Look {activeLook.lookNumber} of {String(ARCHIVE_LOOKS.length).padStart(3, '0')}
          </div>
        </div>

        <div className="archive-carousel">
          {ARCHIVE_LOOKS.map((look, i) => {
            const offset = i - archiveIdx;
            if (Math.abs(offset) > 3) return null;
            const tx = offset * (isTouchDevice ? 148 : 246);
            const tz = -Math.abs(offset) * (isTouchDevice ? 120 : 165);
            const ry = offset === 0 ? 0 : offset < 0 ? 22 : -22;
            const scale = offset === 0 ? 1.07 : Math.max(0.68, 0.9 - Math.abs(offset) * 0.08);
            const opacity = offset === 0 ? 1 : Math.max(0.28, 0.78 - Math.abs(offset) * 0.22);
            return (
              <div
                key={look.id}
                className="archive-card"
                style={{
                  transform: `translateX(${tx}px) translateZ(${tz}px) rotateY(${ry}deg) scale(${scale})`,
                  opacity,
                  zIndex: 10 - Math.abs(offset),
                }}
                onClick={() => {
                  if (offset === 0) {
                    audioRef.current?.playInspectChime();
                    setSelectedLook(look);
                  } else {
                    setArchiveIdx(i);
                  }
                }}
              >
                <img src={look.image} alt={look.title} />
              </div>
            );
          })}
        </div>

        <div className="archive-ruler-wrap">
          <div className="archive-ruler">
            {ARCHIVE_LOOKS.map((look, i) => (
              <button
                key={look.id}
                className={`archive-tick ${i === archiveIdx ? 'active' : ''}`}
                onClick={() => setArchiveIdx(i)}
                aria-label={`Select ${look.title}`}
              >
                {i % 2 === 0 && <span className="archive-tick-year">{look.year}</span>}
              </button>
            ))}
          </div>
          <div className="archive-footer">
            <div>
              <a href="https://shop.brunellocucinelli.com/en-in/" target="_blank" rel="noreferrer">
                Brunello Cucinelli
              </a>
              <a href="https://ii.loropiana.com/en/" target="_blank" rel="noreferrer">
                Loro Piana
              </a>
            </div>
            <div>Use scroll or arrow keys to browse the collection</div>
          </div>
        </div>
      </section>

      {/* ==================== ACT V: CLOSING QUOTE ==================== */}
      <section className={`quote-screen ${showQuote ? 'visible' : ''}`} aria-label="Closing quote">
        <div />
        <div className="quote-center">
          <blockquote className="quote-text">
            “I dream of a work that ensures respect for the human being’s moral and economic dignity.”
          </blockquote>
          <div className="quote-author">· Brunello Cucinelli · Solomeo</div>
        </div>
        <div className="quote-footer">
          <span>Brunello Cucinelli · Solomeo, Umbria</span>
          <button className="back-top-btn" onClick={() => jumpToScroll(0)}>
            Back to the gallery ↑
          </button>
        </div>
      </section>

      {/* ==================== GARMENT MONOGRAPH MODAL ==================== */}
      {selectedLook && (
        <div className="modal-backdrop" onClick={() => setSelectedLook(null)} role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedLook(null)} aria-label="Close">
              <X size={18} />
            </button>
            <div className="modal-image-col">
              <img src={selectedLook.image} alt={selectedLook.title} />
            </div>
            <div className="modal-info-col">
              <div>
                <div className="modal-look-kicker">
                  Look {selectedLook.lookNumber} · {selectedLook.year} · {selectedLook.category}
                </div>
                <h2 className="modal-title">{selectedLook.title}</h2>
                <div className="modal-house">{selectedLook.house}</div>
                <div className="modal-divider" />
                <p className="modal-story">{selectedLook.story}</p>

                <div className="modal-specs">
                  <div>
                    <div className="modal-spec-label">Noble Fiber</div>
                    <div className="modal-spec-val">{selectedLook.fiber}</div>
                  </div>
                  <div>
                    <div className="modal-spec-label">Atelier Origin</div>
                    <div className="modal-spec-val">{selectedLook.origin}</div>
                  </div>
                  <div>
                    <div className="modal-spec-label">Umbrian Palette</div>
                    <div className="modal-spec-val">{selectedLook.palette}</div>
                  </div>
                  <div>
                    <div className="modal-spec-label">Craft</div>
                    <div className="modal-spec-val">Made in Italy</div>
                  </div>
                </div>
              </div>

              <a className="modal-cta" href={selectedLook.sourceUrl} target="_blank" rel="noreferrer">
                <span>View house collection</span>
                <ArrowUpRight size={14} />
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
