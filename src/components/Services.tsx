"use client";

import { useEffect } from "react";

const services = [
  {
    number: "01",
    title: "Web & mobile products",
    description:
      "Responsive websites, progressive web apps and native Android apps that make a strong first impression and are built to be used.",
    tags: ["Next.js", "React", "Kotlin", "Flutter"],
  },
  {
    number: "02",
    title: "Business systems",
    description:
      "Operational dashboards, reliable APIs, and the behind-the-scenes workflows that help teams run better.",
    tags: ["APIs", "Databases", "Automation"],
    delay: "delay-100",
  },
  {
    number: "03",
    title: "Commerce & conversion",
    description:
      "Shop, booking, payment, and notification flows designed around real customers and real operations.",
    tags: ["Payments", "Booking", "E-commerce"],
    delay: "delay-200",
  },
  {
    number: "04",
    title: "Health-focused products",
    description:
      "Pharmacy and medicine-safety software shaped by clinical training: interaction checks, dosing rules with cited sources, and supply-chain traceability.",
    tags: ["Pharmacy systems", "Medicine safety", "Traceability"],
    delay: "delay-300",
  },
];

export default function Services() {
  useEffect(() => {
    const cards = document.querySelectorAll<HTMLElement>(".glass-card");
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
    <section id="services" className="section-padding container">
      <div className="section-heading reveal">
        <p className="section-index">02 / Capabilities</p>
        <h2 className="section-title">From rough idea<br /><em>to reliable release.</em></h2>
      </div>
      <div className="services-grid">
        {services.map(({ number, title, description, tags, delay }) => (
          <div
            key={title}
            className={`glass-card service-card reveal${delay ? ` ${delay}` : ""}`}
          >
            <span className="service-number">{number}</span>
            <h3>{title}</h3>
            <p>{description}</p>
            <div className="service-tags">
              {tags.map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
