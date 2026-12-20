import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import About from "@/components/About";
import Services from "@/components/Services";
import Skills from "@/components/Skills";
import Timeline from "@/components/Timeline";
import Footer from "@/components/Footer";

export default function Home() {
  return (
    <div className="public-site">
      <Navbar />
      <main>
        <Hero />
        <About />
        <Services />
        <Skills />
        <Timeline />
      </main>
      <Footer />
    </div>
  );
}
