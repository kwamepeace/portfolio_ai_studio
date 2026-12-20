export default function Footer() {
  return (
    <footer>
      <div className="container">
        <div className="footer-callout">
          <p>Have a useful problem?</p>
          <a href="/contact">Let&apos;s make something clear. <span aria-hidden="true">↗</span></a>
        </div>
        <div className="social-links">
          <a
            href="https://github.com/kwamepeace"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
          >
            <i className="fab fa-github" />
          </a>
          <a
            href="https://www.linkedin.com/in/elvis-nkrumah-ofori/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="LinkedIn"
          >
            <i className="fab fa-linkedin-in" />
          </a>
          <a
            href="https://x.com/KwamePeace3?t=jyp-ayfg7mLQYDzzg8XAfQ&s=09"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Twitter"
          >
            <i className="fab fa-twitter" />
          </a>
          <a
            href="https://www.instagram.com/elvisofori977?igsh=MTc1b3p2MXQ2ajI1aA=="
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram"
          >
            <i className="fab fa-instagram" />
          </a>
          <a href="mailto:elvisofori977@gmail.com" aria-label="Email">
            <i className="fas fa-envelope" />
          </a>
        </div>
        <div className="footer-meta">
          <p>&copy; 2026 Elvis Ofori Nkrumah</p>
          <p>Designed &amp; Built by Elvis Nkrumah</p>
        </div>
      </div>
    </footer>
  );
}
