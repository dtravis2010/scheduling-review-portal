// SiteHeader.jsx: the one header on every page: site name, navigation, and a
// "Skip to content" link. Which links exist is decided by the build (Home.jsx).
//
// links: [{ id, label, href }] or, for a labelled pair,
//        [{ id, label, links: [{ id, label, href }] }]
// current: the id of the page being shown.
// homeHref: where the site name goes (the page the site opens on).
import { useEffect, useId, useRef, useState } from 'react';
import './shell.css';

// A real link to "#main" would change the address, which picks the page here,
// so the skip link moves focus itself.
const skipToContent = (e) => {
  e.preventDefault();
  const main = document.querySelector('main');
  if (!main) return;
  main.setAttribute('tabindex', '-1');
  main.focus();
  main.scrollIntoView?.({ block: 'start' });
};

const NavLink = ({ link, current, groupLabel }) => (
  <a
    className="site-nav-link"
    href={link.href}
    aria-current={current === link.id ? 'page' : undefined}
    aria-label={groupLabel ? `${groupLabel}: ${link.label}` : undefined}
  >
    {link.label}
  </a>
);

export default function SiteHeader({ links, current, homeHref = '#find' }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const navId = useId();

  // Following a link closes the menu, and so does the browser's Back button.
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, []);

  const closeMenu = () => {
    setOpen(false);
    menuRef.current?.focus();
  };

  return (
    <header
      className="site-header"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.preventDefault();
        closeMenu();
      }}
    >
      <a className="skip-link" href="#main" onClick={skipToContent}>Skip to content</a>
      <div className="site-header-inner">
        <a className="site-name" href={homeHref}>Scheduling Review Portal</a>
        <button
          type="button"
          ref={menuRef}
          className="site-menu-button"
          aria-expanded={open}
          aria-controls={navId}
          onClick={() => setOpen((v) => !v)}
        >
          Menu <span aria-hidden="true">{open ? '✕' : '☰'}</span>
        </button>
        <nav
          id={navId}
          className={`site-nav${open ? ' is-open' : ''}`}
          aria-label="Site"
          onClick={(e) => { if (open && e.target.closest('a')) closeMenu(); }}
        >
          <ul>
            {links.map((l) => (
              <li key={l.id}>
                {l.links ? (
                  <div className="site-nav-group">
                    <span className="site-nav-group-label" aria-hidden="true">{l.label}:</span>
                    {l.links.map((sub) => <NavLink key={sub.id} link={sub} current={current} groupLabel={l.label} />)}
                  </div>
                ) : (
                  <NavLink link={l} current={current} />
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
