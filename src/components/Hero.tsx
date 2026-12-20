"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function Hero() {
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("active");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: "0px 0px -50px 0px" }
    );

    document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <section id="hero" className="hero container">
        <div className="hero-layout">
          <div className="hero-content reveal">
            <div className="hero-kicker">
              <span className="status-dot" aria-hidden="true" />
              PharmD graduate · full-stack developer · Ho, Ghana
            </div>
            <h1>Complex work.<br /><em>Clear products.</em></h1>
            <p className="hero-lede">
              I&apos;m Elvis — a Doctor of Pharmacy graduate and full-stack developer
              building health-tech and digital products that feel obvious to use and
              dependable underneath.
            </p>
            <div className="hero-ctas">
              <Link href="/projects" className="btn btn-primary">
                See selected work <span aria-hidden="true">↘</span>
              </Link>
              <Link href="/contact" className="btn btn-outline">
                Let&apos;s talk <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>

          <aside className="hero-note reveal delay-200" aria-label="Working philosophy">
            <div className="note-topline">
              <span>Field note / 001</span>
              <span>2026</span>
            </div>
            <p className="note-quote">
              “The best interface is the one that gives people their confidence back.”
            </p>
            <div className="note-diagram" aria-hidden="true">
              <span>CLARITY</span>
              <i>+</i>
              <span>CRAFT</span>
              <i>+</i>
              <span>CARE</span>
              <b>=</b>
              <strong>USEFUL</strong>
            </div>
            <div className="note-footer">
              <span>Strategy</span><span>Interface</span><span>Engineering</span>
            </div>
          </aside>
        </div>
      </section>

      <section className="proof-strip" aria-label="Current focus">
        <p>Currently shipping</p>
        <div><span>01</span> Medicine traceability</div>
        <div><span>02</span> Pharmacy software</div>
        <div><span>03</span> Client products</div>
      </section>
    </>
  );
}
