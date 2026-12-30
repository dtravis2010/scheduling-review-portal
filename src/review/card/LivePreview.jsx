// LivePreview.jsx — the card as it will look once saved. Rebuilding a whole
// card is slow, so it waits for a short pause in typing.
import { useEffect, useMemo, useState } from 'react';
import { buildCardHTML, buildCRCardHTML } from '../../cardBuilder';
import StoredCard from './StoredCard';

const PAUSE_MS = 400;

const LivePreview = ({ value, page, entityLinks }) => {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (value === shown) return undefined;
    const timer = setTimeout(() => setShown(value), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value, shown]);
  const html = useMemo(
    () => (page === 'SCH' ? buildCardHTML(shown, entityLinks) : buildCRCardHTML(shown, entityLinks)),
    [shown, page, entityLinks],
  );
  return (
    <section className="xc-live-preview" aria-label="Preview of your edits">
      <h3 className="xc-subheading">Preview</h3>
      <p className="ui-hint">How the card will look once you save.</p>
      <StoredCard html={html} />
    </section>
  );
};

export default LivePreview;
