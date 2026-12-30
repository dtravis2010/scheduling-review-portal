// src/review/page/ResultPanel.jsx — what the last upload or download did, kept
// on the page so it can be read again and copied.
//   result: { tone: 'ok' | 'info' | 'problem', title, text, sections: [{ heading, items }], note }
export default function ResultPanel({ result, onDismiss }) {
  const problem = result?.tone === 'problem';
  const panel = result && (
    <section className={`ui-banner${result.tone === 'info' ? '' : ` ui-banner--${result.tone}`} ep-result`}>
      <div className="ep-result-body">
        <h2 className="ep-result-title">{result.title}</h2>
        {result.text && <p>{result.text}</p>}
        {result.sections?.map((s) => (
          <div key={s.heading}>
            <h3 className="ep-result-heading">{s.heading}</h3>
            <ul>{s.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ))}
        {result.note && <p className="ep-result-note">{result.note}</p>}
      </div>
      <button type="button" className="ui-btn ui-btn--small" onClick={onDismiss}>Dismiss</button>
    </section>
  );
  // The status region is always on the page, so screen readers notice new content.
  return (
    <>
      <div role="status">{!problem && panel}</div>
      {problem && <div role="alert">{panel}</div>}
    </>
  );
}
