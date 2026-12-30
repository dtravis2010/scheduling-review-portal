// src/review/page/ScrollStrip.jsx — a row that scrolls sideways when it doesn't
// fit, with an arrow at each end that has more. The arrows are for pointer and
// touch only: the keyboard already brings each control into view.
import { useEffect, useRef, useState } from 'react';

const NONE = { left: false, right: false };

export default function ScrollStrip({ stripRef, className, children, ...rest }) {
  const own = useRef(null);
  const ref = stripRef || own;
  const [more, setMore] = useState(NONE);

  // After every render too: a chip's count or label can change the row's width.
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  });

  const arrow = (side, sign) => more[side] && (
    <button
      type="button"
      className={`ep-strip-arrow ep-strip-arrow--${side}`}
      aria-hidden="true"
      tabIndex={-1}
      onClick={() => ref.current.scrollBy({ left: sign * ref.current.clientWidth * 0.7, behavior: 'smooth' })}
    >
      {side === 'left' ? '‹' : '›'}
    </button>
  );
  return (
    <div className="ep-strip">
      <div {...rest} className={className} ref={ref}>{children}</div>
      {arrow('left', -1)}
      {arrow('right', 1)}
    </div>
  );
}
