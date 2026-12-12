import React from 'react';
import Link from 'next/link';
import { Logo } from './Logo';

export function AuthBrandingPanel() {
  return (
    <section className="auth-left-panel" aria-label="Streamline Branding">
      <div className="auth-left-brand">
        <Link href="/" className="brand-link" aria-label="Streamline Home">
          <Logo variant="full" size={28} />
        </Link>
      </div>

      <div className="auth-hero-copy">
        <h1 className="auth-hero-title">
          Go live from your browser.{' '}
          <span className="auth-highlight-cyan">No setup, no software.</span>
        </h1>
        <p className="auth-hero-desc">
          Camera, adaptive-quality playback and your creator studio in one calm, fast workspace.
        </p>
        <div className="auth-glass">
          <span>Stream straight from your camera</span>
          <span>Viewers get the best quality for their connection</span>
          <span>Optional OBS support with a private stream key</span>
        </div>
      </div>

      <div className="auth-left-footer">
        <span className="auth-caption-line" aria-hidden="true" />
        <span className="auth-caption-text">BUILT FOR CREATORS</span>
      </div>
    </section>
  );
}

export default AuthBrandingPanel;
