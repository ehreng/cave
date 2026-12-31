'use client';

import { useEffect, useState } from 'react';

/**
 * The house mark. The still is the default. The clip loads only after
 * a click, and only when the person has not asked for reduced motion.
 * Figures and words stay in HTML. The picture has none.
 */
export default function Aperture() {
  const [ready, setReady] = useState(false);
  const [reduce, setReduce] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduce(media.matches);
    setReady(true);
    const onChange = () => setReduce(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return (
    <figure className="site-mark">
      {playing && !reduce ? (
        <video
          className="site-mark-media"
          src="/mark/aperture.mp4"
          poster="/mark/seal.jpg"
          width={960}
          height={960}
          autoPlay
          muted
          playsInline
          controls
          preload="none"
          onEnded={() => setPlaying(false)}
        />
      ) : (
        <img
          className="site-mark-media"
          src="/mark/seal.jpg"
          width={960}
          height={960}
          alt="A round basalt seal on black, with a vertical aperture and a bone-colored ring."
        />
      )}
      <figcaption>
        <span>The mark. Decoration only.</span>
        {ready && !reduce && !playing && (
          <button type="button" onClick={() => setPlaying(true)}>
            Run the ring
          </button>
        )}
        {ready && reduce && <span>Motion is off. The seal stays still.</span>}
      </figcaption>
    </figure>
  );
}
