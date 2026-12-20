"use client";

import { useEffect } from "react";

const timelineItems = [
  {
    date: "Oct 2026 — Present",
    title: "Co-founder & CTO, DFX",
    description:
      "Building a pre-pilot start-up that records every handoff of a medicine batch from manufacturer to pharmacy, so stock can be traced and patients can check that a pack is genuine. Django backend with an append-only event log, a Flutter field app that works offline, and a React dispatch dashboard.",
    tags: ["Django", "Flutter", "Traceability"],
  },
  {
    date: "Sep 2025 — Present",
    title: "Independent product developer",
    description:
      "Built PharmaCare PMS, an offline-first pharmacy management system with 17 releases, and launched client products including Dermapharm and Nafex Travels, from checkout flows and client portals to admin dashboards and deployment.",
    tags: ["Pharmacy software", "E-commerce", "Next.js"],
    delay: "delay-100",
  },
  {
    date: "Sep 2025 — Aug 2026",
    title: "Advanced clinical rotations",
    description:
      "Eleven months at the Eastern Regional Hospital, Koforidua, across internal medicine, accident and emergency, surgery, HIV specialty care, mental health, child and maternal health and ambulatory care, plus community and regulatory placements in Ho.",
    tags: ["Ward rounds", "Medication review", "SOAPO care plans"],
    delay: "delay-200",
  },
  {
    date: "2025 — 2026",
    title: "PharmD thesis research",
    description:
      "Assessed adherence to guideline-based STI management at the Eastern Regional Hospital across 595 outpatient encounters. Found 60.1% adherence to the Ghana STG and 22.3% to the WHO 2021 guideline, and recommended aligning the national gonorrhoea regimen with WHO guidance.",
    tags: ["Retrospective study", "SPSS", "Antimicrobial stewardship"],
    delay: "delay-300",
  },
  {
    date: "2025",
    title: "ALX Africa — Backend Web Development",
    description:
      "Nine-month programme in Python, SQL, Django, Django REST Framework and PostgreSQL. Capstone: a stock-portfolio tracker REST API with token authentication, per-user portfolios and automatic valuation.",
    tags: ["Django REST", "Python", "PostgreSQL"],
  },
  {
    date: "2023",
    title: "Pharmacist Intern, Ho Teaching Hospital",
    description:
      "Dispensed prescriptions under pharmacist supervision, checking dose, frequency, duration and interactions, counselled patients on their medicines, and worked on individualised treatment plans and medication reviews.",
    tags: ["Dispensing", "Patient counselling", "Medication review"],
    delay: "delay-100",
  },
  {
    date: "2021 — 2026",
    title: "Doctor of Pharmacy (PharmD), UHAS",
    description:
      "Graduated from the University of Health and Allied Sciences, Ho, in November 2026 with a CGPA of 3.51/4.00 and the 2024 Dean's Award for Top Performing Student. Grade A in Pharmacovigilance, Clinical Toxicology, Pharmacoepidemiology and Evidence-Based Pharmacy Practice, among others.",
    tags: ["UHAS", "Dean's Award 2024", "Clinical pharmacy"],
    delay: "delay-200",
  },
];

export default function Timeline() {
  useEffect(() => {
    const cards = document.querySelectorAll<HTMLElement>(".timeline-card");
    cards.forEach((card) => {
      card.addEventListener("mousemove", (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
        card.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
      });
    });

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
    <section id="journey" className="section-padding container">
      <div className="section-heading reveal">
        <p className="section-index">04 / Journey</p>
        <h2 className="section-title">Different disciplines.<br /><em>One useful point of view.</em></h2>
      </div>
      <div className="timeline-container">
        {timelineItems.map(({ date, title, description, tags, delay }) => (
          <div
            key={title}
            className={`timeline-item reveal${delay ? ` ${delay}` : ""}`}
          >
            <div className="glass-card timeline-card">
              <span className="timeline-date">{date}</span>
              <h3>{title}</h3>
              <p>{description}</p>
              <div className="service-tags" style={{ marginTop: "1rem" }}>
                {tags.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
