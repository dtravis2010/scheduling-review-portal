import { Component } from 'react';

// Catches a part of the page that fails to load or draw — most often a code file
// that couldn't download (offline, or a tab left open across a deploy that
// removed the old files) — and offers a reload instead of a blank page.
// Each route has its own boundary, so leaving the route clears the error.
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('Part of the page failed to load', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="lookup-page">
        <section className="notice-panel live-status" role="alert">
          <h1>This part of the page didn’t load</h1>
          <p>Reload the page. If it keeps happening, check your connection or let your supervisor know.</p>
          <button type="button" className="chip-button live-status__retry" onClick={() => window.location.reload()}>
            Reload the page
          </button>
        </section>
      </main>
    );
  }
}
