"use client";

import { useEffect } from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

type Project = {
  href?: string;
  image?: string;
  imageAlt?: string;
  secondaryImage?: string;
  secondaryImageAlt?: string;
  codeLabel?: string;
  code?: string;
  eyebrow: string;
  title: string;
  description: string;
  tech: string[];
  liveLinks: { label: string; href: string }[];
  github?: string;
};

const projects: Project[] = [
  {
    href: "https://dermapharmglobal.com",
    image: "/projects/dermapharm-live.jpg",
    imageAlt: "Dermapharm live site hero",
    eyebrow: "Launched · 2026",
    title: "Dermapharm",
    description:
      "A clinical skincare and wellness platform that lets customers discover products, build routines, book consultations, and shop with confidence.",
    tech: ["Next.js", "E-commerce", "Consultations", "Payments"],
    liveLinks: [{ label: "Visit live site", href: "https://dermapharmglobal.com" }],
    github: "https://github.com/kwamepeace/dermapharm",
  },
  {
    href: "https://nafextravels.com",
    image: "/projects/nafex-live.avif",
    imageAlt: "Nafex Travels live site hero",
    secondaryImage: "/projects/nafex-admin-live.png",
    secondaryImageAlt: "Nafex Travels admin client workspace",
    eyebrow: "Live client platform",
    title: "Nafex Travels",
    description:
      "A connected digital suite for a Ghanaian travel and education consultancy: a conversion-focused public site, staff administration, and a client portal.",
    tech: ["Public site", "Admin platform", "Client portal", "Deployment"],
    liveLinks: [
      { label: "Public site", href: "https://nafextravels.com" },
      { label: "Admin", href: "https://admin.nafextravels.com/login" },
      { label: "Client portal", href: "https://portal.nafextravels.com/login" },
    ],
  },
  {
    href: "https://pms-tracking-api.vercel.app",
    image: "/projects/pharmacare-pwa-live.png",
    imageAlt: "PharmaCare continuity register sign-in screen",
    secondaryImage: "/projects/pharmacare-portal-live.png",
    secondaryImageAlt: "PharmaCare stock-taking portal sign-in screen",
    eyebrow: "Offline-first pharmacy software",
    title: "PharmaCare PMS",
    description:
      "Offline-first pharmacy software for Ghanaian community pharmacies: multi-batch FEFO inventory, point of sale with Mobile Money, severity-graded drug-interaction checks, and cloud sync. Seventeen releases shipped through a Windows installer with automatic updates, plus a continuity register, stock-taking portal and hosted licensing.",
    tech: ["Electron", "React", "SQLite", "Supabase"],
    liveLinks: [
      { label: "Product site", href: "https://pms-tracking-api.vercel.app/" },
      { label: "Continuity register", href: "https://pms-tracking-api.vercel.app/pwa" },
      { label: "Stock portal", href: "https://pms-tracking-api.vercel.app/portal" },
    ],
  },
  {
    codeLabel: "DFX / custody log",
    code: `SCAN    batch → warehouse\nHANDOFF warehouse → distributor\nCHECK   two-person load  ✓\n\nVERIFY  patient pack\n200     { "genuine": true }`,
    eyebrow: "Co-founder & CTO · Pre-pilot",
    title: "DFX",
    description:
      "Medicine supply-chain traceability that records every handoff of a batch from manufacturer to pharmacy, so stock can be traced and patients can check a pack is genuine. An append-only Django event log, an offline Flutter field app that flags copied tags and expired stock, and a React dispatch dashboard.",
    tech: ["Django", "Flutter", "React", "GS1"],
    liveLinks: [],
  },
  {
    codeLabel: "Dosing engine",
    code: `INPUT   weight · age · indication\nRULE    weight band → dose cap\nSOURCE  Ghana STG · WHO\nROUND   to a measurable volume\nOUTPUT  dose · frequency · packs`,
    eyebrow: "In development",
    title: "Paediatric dosing calculator",
    description:
      "A web tool for nurses, doctors and pharmacists: enter a child's weight to get the dose, frequency and number of bottles or packs to dispense, with Ghana STG and WHO recommendations side by side. Every rule carries a source citation, and no AI produces dose figures.",
    tech: ["TypeScript", "React", "Vitest", "Supabase"],
    liveLinks: [],
    github: "https://github.com/kwamepeace/dosing_assistant",
  },
  {
    codeLabel: "KinoWave / player",
    code: `SEARCH  10,000+ live channels\nPLAY    stream.m3u8\nERROR   → next server\n\nCI      signed APK on every push`,
    eyebrow: "Android & web · 2026",
    title: "KinoWave",
    description:
      "Free live TV and 24/7 film channels from the open-source iptv-org catalogue, with search by country, language or genre, profiles, continue watching and picture-in-picture. The player falls back to the next server when a stream fails.",
    tech: ["Kotlin", "Jetpack Compose", "Media3", "React"],
    liveLinks: [],
    github: "https://github.com/kwamepeace/kinowave",
  },
];


type ProjectPreviewImageProps = {
  src: string;
  alt: string;
  eager?: boolean;
};

function ProjectPreviewImage({ src, alt, eager = false }: ProjectPreviewImageProps) {
  const fileName = src.split("/").pop()?.replace(/\.[^.]+$/, "");
  const optimizedPath = `/projects/optimized/${fileName}`;
  const sizes = "(max-width: 800px) 100vw, 55vw";

  return (
    <picture>
      <source
        type="image/avif"
        srcSet={`${optimizedPath}-640.avif 640w, ${optimizedPath}-1200.avif 1200w`}
        sizes={sizes}
      />
      <source
        type="image/webp"
        srcSet={`${optimizedPath}-640.webp 640w, ${optimizedPath}-1200.webp 1200w`}
        sizes={sizes}
      />
      <img
        src={src}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
      />
    </picture>
  );
}
export default function ProjectsPage() {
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
      { threshold: 0.1 }
    );
    document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="public-site">
      <Navbar />
      <main className="work-page">
        <section className="work-intro container reveal">
          <p className="eyebrow">Selected work</p>
          <h1>Built for the people on the other side of the screen.</h1>
          <p>
            Launched products, pharmacy systems and health-tech work in progress, where
            clinical training, interface and engineering come together.
          </p>
        </section>

        <section className="work-list container" aria-label="Featured projects">
          {projects.map((project, index) => (
            <article className="work-card reveal" key={project.title}>
              <div className={`work-visual ${project.image ? "has-image" : "is-code"}`}>
                {project.image && project.href ? (
                  <>
                    <div className="browser-bar" aria-hidden="true">
                      <span /><span /><span />
                      <b>{project.href.replace("https://", "")}</b>
                    </div>
                    <ProjectPreviewImage
                      src={project.image}
                      alt={project.imageAlt ?? project.title}
                      eager={index === 0}
                    />
                    {project.secondaryImage && (
                      <div className="work-shot-inset">
                        <ProjectPreviewImage
                          src={project.secondaryImage}
                          alt={project.secondaryImageAlt ?? project.title}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="code-window" aria-hidden="true">
                    <span>{project.codeLabel}</span>
                    <pre>{project.code}</pre>
                  </div>
                )}
              </div>
              <div className="work-copy">
                <p className="eyebrow">{project.eyebrow}</p>
                <h2>{project.title}</h2>
                <p>{project.description}</p>
                <ul className="project-tech" aria-label={`${project.title} technologies`}>
                  {project.tech.map((item) => <li key={item}>{item}</li>)}
                </ul>
                <div className="work-links">
                  {project.liveLinks.map((link) => (
                    <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
                      {link.label} <i className="fas fa-arrow-up-right-from-square" />
                    </a>
                  ))}
                  {project.github && (
                    <a href={project.github} target="_blank" rel="noopener noreferrer" className="quiet-link">
                      Source <i className="fab fa-github" />
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>

        <section className="work-outro container reveal">
          <p>Have a service, workflow, or good idea that needs a better digital home?</p>
          <a href="/contact" className="btn btn-primary">Let&apos;s make it useful <i className="fas fa-arrow-right" /></a>
        </section>
      </main>
      <Footer />
    </div>
  );
}
