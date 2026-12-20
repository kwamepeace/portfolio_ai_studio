"use client";

import { useEffect } from "react";

export default function About() {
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
    <section id="about" className="section-padding container">
      <div className="section-heading reveal">
        <p className="section-index">01 / About</p>
        <h2 className="section-title">A clinical eye.<br /><em>A builder&apos;s mind.</em></h2>
      </div>
      <div className="bio-layout">
        <div className="bio-text reveal delay-100">
          <p className="bio-lede">My work lives where human needs meet technical systems.</p>
          <div className="bio-columns">
            <p>
              I&apos;m a Doctor of Pharmacy graduate of the University of Health and Allied
              Sciences, Ho, with eleven months of clinical rotations at the Eastern Regional
              Hospital, Koforidua, across internal medicine, emergency care, surgery, HIV,
              mental health, and child and maternal health. My thesis assessed prescriber
              adherence to STI treatment guidelines across 595 hospital records.
            </p>
            <p>
              I also build software in TypeScript, Python, Kotlin and Dart. I co-founded DFX
              as CTO to trace medicines from manufacturer to patient, built PharmaCare PMS,
              an offline-first pharmacy system with 17 releases, and ship client products
              like Dermapharm and Nafex Travels. Pharmacy taught me to design around real
              people, not ideal scenarios.
            </p>
          </div>
        </div>
        <div className="about-ledger reveal delay-200" aria-label="At a glance">
          <div><span>01</span><p>Dean&apos;s Award for Top Performing Student, 2024. CGPA 3.51/4.00.</p></div>
          <div><span>02</span><p>Eleven months of advanced clinical rotations.</p></div>
          <div><span>03</span><p>Seventeen PharmaCare PMS releases shipped.</p></div>
        </div>
      </div>
    </section>
  );
}
