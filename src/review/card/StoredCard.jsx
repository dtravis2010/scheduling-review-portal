// StoredCard.jsx — draws a card's HTML as schedulers see it.
import { memo, useEffect, useRef } from 'react';

// Card HTML embeds header images with SharePoint-relative paths
// (/sites/VCCEnterprise/...) that only resolve on SharePoint, so here every one
// would show a broken-image icon. Images that fail to load are hidden; they
// still appear once the card is on SharePoint.
// Memoized so typing in the comment box doesn't redraw the card.
const StoredCard = memo(({ html }) => {
  const ref = useRef(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const hide = (img) => {
      img.style.display = 'none';
      // Collapse the fixed-width image cell so the title can use the full width.
      const cell = img.closest('td');
      if (cell && !cell.textContent.trim()) cell.style.width = '0';
    };
    root.querySelectorAll('img').forEach((img) => {
      if (img.complete && img.naturalWidth === 0) hide(img);
      else img.addEventListener('error', () => hide(img), { once: true });
    });
  }, [html]);

  if (!html) return <p className="xc-empty">There is nothing on this card yet.</p>;
  return <div ref={ref} className="html-content legacy-content-wrapper xc-stored" dangerouslySetInnerHTML={{ __html: html }} />;
});

export default StoredCard;
