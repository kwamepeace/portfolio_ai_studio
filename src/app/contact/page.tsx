"use client";

import { useState, useEffect } from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

export default function ContactPage() {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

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

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatus("sending");
    const form = e.currentTarget;
    const data = new FormData(form);

    try {
      const res = await fetch(
        process.env.NEXT_PUBLIC_FORMSPREE_ENDPOINT ||
          "https://formspree.io/f/manelbgy",
        {
          method: "POST",
          body: data,
          headers: { Accept: "application/json" },
        }
      );
      if (res.ok) {
        setStatus("sent");
        form.reset();
      } else {
        setStatus("error");
      }
    } catch {
      setStatus("error");
    }
  };

  return (
    <div className="public-site">
      <Navbar />
      <main className="pt-responsive" style={{ minHeight: "80vh" }}>
        <section id="contact" className="section-padding container contact-section">
          <div className="glass-card contact-card reveal">
            <div className="contact-header">
              <h2>Ready to Start a Project?</h2>
              <h2
                className="text-gradient responsive-heading"
                style={{ marginTop: "0.5rem" }}
              >
                Let&apos;s Talk.
              </h2>
              <p>
                Whether you need a full web stack configured, advanced data
                extraction using Jotform, or robust full-stack architecture, my
                inbox is open.
              </p>
            </div>

            {status === "sent" ? (
              <div
                style={{
                  textAlign: "center",
                  padding: "2rem",
                  color: "var(--primary)",
                }}
              >
                <i
                  className="fas fa-check-circle"
                  style={{ fontSize: "3rem", marginBottom: "1rem" }}
                />
                <p style={{ fontSize: "1.2rem" }}>
                  Message sent! I&apos;ll get back to you soon.
                </p>
              </div>
            ) : (
              <form className="contact-form" onSubmit={handleSubmit}>
                <div className="form-group">
                  <input
                    type="text"
                    name="name"
                    className="form-control"
                    placeholder="Your Name"
                    required
                  />
                </div>
                <div className="form-group">
                  <input
                    type="email"
                    name="email"
                    className="form-control"
                    placeholder="Your Email"
                    required
                  />
                </div>
                <div className="form-group">
                  <textarea
                    name="message"
                    className="form-control"
                    placeholder="Tell me about your project or service request..."
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary submit-btn"
                  disabled={status === "sending"}
                >
                  {status === "sending" ? (
                    "Sending..."
                  ) : (
                    <>
                      Send Message{" "}
                      <i
                        className="fas fa-paper-plane"
                        style={{ marginLeft: "8px" }}
                      />
                    </>
                  )}
                </button>
                {status === "error" && (
                  <p style={{ color: "var(--accent)", textAlign: "center" }}>
                    Something went wrong. Please try again or email directly.
                  </p>
                )}
              </form>
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
