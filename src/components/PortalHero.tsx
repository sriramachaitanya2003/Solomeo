import { useEffect, useRef, useState } from 'react';

interface PortalHeroProps {
  visible: boolean;
  entering: boolean;
  soundOn: boolean;
  onEnter: () => void;
  onToggleSound: () => void;
}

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

/** Real photographic alpha-masked botanical branches framing both sides of the Solomeo portal */
function OliveBranchCluster({ side }: { side: 'left' | 'right' }) {
  const isLeft = side === 'left';
  return (
    <div className={`olive-photo-wrap olive-${side}`} aria-hidden="true">
      <img
        src={isLeft ? '/assets/olive_alpha_2.png' : '/assets/olive_alpha_1.png'}
        alt=""
        className="olive-photo-img"
      />
      <img
        src={isLeft ? '/assets/olive_alpha_1.png' : '/assets/olive_alpha_2.png'}
        alt=""
        className="olive-photo-img olive-photo-secondary"
      />
    </div>
  );
}

export default function PortalHero({
  visible,
  entering,
  soundOn,
  onEnter,
  onToggleSound,
}: PortalHeroProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [hoveredEnter, setHoveredEnter] = useState(false);

  // Smooth mouse parallax tracking
  useEffect(() => {
    if (!visible) return;
    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;
    let raf = 0;

    const onMove = (e: PointerEvent) => {
      targetX = (e.clientX / window.innerWidth - 0.5) * 2;
      targetY = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const tick = () => {
      curX += (targetX - curX) * 0.06;
      curY += (targetY - curY) * 0.06;
      setParallax({ x: curX, y: curY });
      raf = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove);
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [visible]);

  // Live 60fps floating golden dusk pollen & sunlit dust particles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const resize = () => {
      canvas.width = window.innerWidth * Math.min(window.devicePixelRatio, 2);
      canvas.height = window.innerHeight * Math.min(window.devicePixelRatio, 2);
    };
    resize();
    window.addEventListener('resize', resize);

    const motes = Array.from({ length: 68 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 2.4,
      vx: (Math.random() - 0.5) * 0.00018,
      vy: -0.00008 - Math.random() * 0.00016,
      alpha: 0.16 + Math.random() * 0.52,
      phase: Math.random() * Math.PI * 2,
    }));

    let t = 0;
    const draw = () => {
      t += 0.016;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      for (const m of motes) {
        m.x += m.vx + Math.sin(t * 0.6 + m.phase) * 0.00008;
        m.y += m.vy;
        if (m.y < -0.04) {
          m.y = 1.04;
          m.x = Math.random();
        }
        if (m.x < -0.04) m.x = 1.04;
        if (m.x > 1.04) m.x = -0.04;

        const pulse = 0.55 + 0.45 * Math.sin(t * 1.4 + m.phase);
        const px = m.x * w;
        const py = m.y * h;
        const rad = m.r * (canvas.width / 1280) * 3.2;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, `rgba(255, 238, 196, ${m.alpha * pulse})`);
        g.addColorStop(0.4, `rgba(224, 188, 124, ${m.alpha * pulse * 0.35})`);
        g.addColorStop(1, 'rgba(200, 160, 96, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [visible]);

  const bgShiftX = parallax.x * -14;
  const bgShiftY = parallax.y * -10;
  const fgShiftX = parallax.x * -38;
  const fgShiftY = parallax.y * -22;
  const typeShiftX = parallax.x * 10;
  const typeShiftY = parallax.y * 6;

  return (
    <section
      className={`portal-hero ${!visible ? 'hidden' : ''} ${entering ? 'entering' : ''} ${hoveredEnter ? 'door-lit' : ''}`}
      aria-label="Entrance to Brunello Cucinelli Solomeo"
    >
      {/* Layer 1: Photographic Italian Facade at Golden Dusk with subtle parallax depth */}
      <div
        className="portal-hero-bg"
        style={{
          transform: entering
            ? `scale(1.85) translate3d(${bgShiftX}px, 3%, 0)`
            : `scale(1.09) translate3d(${bgShiftX}px, ${bgShiftY}px, 0)`,
          backgroundImage: `url('/assets/solomeo_facade.jpg'), radial-gradient(ellipse at 50% 44%, #6a533a 0%, #1c150f 62%, #07080a 100%)`,
        }}
      />

      {/* Layer 2: Golden Hour Diagonal Sunbeam & Doorway Threshold Warm Glow */}
      <div className="portal-sunbeams" />
      <div className="portal-door-glow" />

      {/* Layer 3: Atmospheric Twilight Vignette */}
      <div className="portal-hero-vignette" />

      {/* Layer 4: Live 60fps Drifting Golden Dusk Pollen & Dust Motes */}
      <canvas ref={canvasRef} className="portal-dust-canvas" />

      {/* Layer 5: Foreground Out-of-Focus Swaying Olive Branch Framing (depth mirror to Monet's wisteria!) */}
      <div
        className="portal-botanical-layer"
        style={{
          transform: entering
            ? `scale(1.42) translate3d(${fgShiftX * 2}px, ${fgShiftY}px, 0)`
            : `translate3d(${fgShiftX}px, ${fgShiftY}px, 0)`,
        }}
      >
        <OliveBranchCluster side="left" />
        <OliveBranchCluster side="right" />
      </div>

      {/* Layer 6: Spatial Editorial Display Typography & Magnetic ENTER Ring */}
      <div
        className="portal-hero-content"
        style={{
          transform: `translate3d(${typeShiftX}px, ${typeShiftY}px, 0)`,
        }}
      >
        <div className="portal-hero-year">1978</div>
        <div className="portal-hero-rule">
          <span>Years of Cashmere</span>
        </div>
        <h1 className="portal-hero-brand">BRUNELLO CUCINELLI</h1>

        <button
          className="portal-hero-enter"
          onClick={onEnter}
          onMouseEnter={() => setHoveredEnter(true)}
          onMouseLeave={() => setHoveredEnter(false)}
          aria-label="Enter the Solomeo atelier experience"
        >
          <span className="enter-ring-outer" />
          <span className="enter-ring-inner">ENTER</span>
        </button>

        <button className="portal-hero-sound" onClick={onToggleSound}>
          <Equalizer playing={soundOn} />
          <span>{soundOn ? 'Sound on' : 'Sound off'}</span>
        </button>
      </div>

      <div className="portal-hero-foot">
        Solomeo, Umbria · Independent tribute featuring curated Brunello Cucinelli &amp; Loro Piana references
      </div>
    </section>
  );
}
