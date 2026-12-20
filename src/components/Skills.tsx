"use client";

import { useEffect } from "react";

const skills = [
  { group: "Build", items: "TypeScript · Python · Next.js · React · Django REST" },
  { group: "Mobile & desktop", items: "Kotlin · Jetpack Compose · Flutter · Electron" },
  { group: "Data", items: "PostgreSQL · Supabase · SQLite · Prisma · SPSS" },
  { group: "Deliver", items: "Vercel · GitHub Actions · Docker · Sentry · Paystack" },
  { group: "Clinical", items: "Pharmaceutical care · Medication review · Pharmacovigilance · Ghana STG & WHO" },
];

export default function Skills() {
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
    <section
      id="skills"
      className="section-padding container"
    >
      <div className="section-heading reveal">
        <p className="section-index">03 / Toolkit</p>
        <h2 className="section-title">Broad enough to ship.<br /><em>Focused enough to care.</em></h2>
      </div>
      <div className="skills-container reveal delay-100">
        {skills.map(({ group, items }) => (
          <div key={group} className="skill-pill">
            <span>{group}</span>
            <p>{items}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
