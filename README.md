# Elvis Ofori Nkrumah - Developer Portfolio

Welcome to the source code for my personal developer portfolio! This iteration of the portfolio has been completely redesigned from a monolithic HTML file into a scalable, high-performance **Astro** application. 

The site showcases a premium dark-mode aesthetic built entirely with vanilla CSS (no Tailwind dependency), utilizing advanced techniques like glassmorphism, dynamic DOM intersection observers, and CSS keyframe animations.

## ✨ Key Features

* **Astro File-Based Routing:** The single-page site was deconstructed into modular, reusable components (`.astro`) providing dedicated lightning-fast static routes (`/about`, `/projects`, `/services`, etc.).
* **Premium UI/UX:** Features a custom color palette defined by sleek cyan (`#06b6d4`) and violet (`#8b5cf6`) gradients against a deep slate (`#0f172a`) background.
* **Glassmorphism Design:** Navigation bars, project cards, service grids, and timeline elements utilize modern `backdrop-filter: blur(12px)` over semi-transparent backgrounds.
* **Dynamic Animations:** 
  * Custom `IntersectionObserver` scripts that trigger elegant fade-up animations on elements as they scroll into the viewport.
  * Ambient floating gradient orbs in the background.
  * A scroll tracking progress bar fixed to the top of the browser.
* **Developer Timeline:** A dynamic vertical timeline mapping out my growth trajectory, from mastering the ALX Foundation all the way up to architecting scalable Django backends and deploying React/Next.js systems for production clients.

## 🛠️ Technology Stack

* **Framework:** [Astro](https://astro.build/) (Zero-JS by default framework)
* **Styling:** Custom Vanilla CSS with robust Custom Properties (CSS variables) for strict theme enforcement.
* **Interactivity:** Vanilla JavaScript strictly bound to client-side `<script>` tags for scroll observers, interactive glow effects, and mobile navigation toggles.
* **Icons & Fonts:** Font Awesome & Google Fonts (Inter, Outfit)
* **Hosting:** Optimized for zero-configuration deployment on [Vercel](https://vercel.com/)

## 🚀 Local Development

All CLI commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `npm install`             | Installs dependencies                            |
| `npm run dev`             | Starts local dev server at `localhost:4321`      |
| `npm run build`           | Builds the production site to `./dist/`          |
| `npm run preview`         | Previews the `./dist/` build locally             |

## 📂 Project Structure

```text
/
├── public/
│   ├── favicon_io/       # Suite of modern favicons (Apple touch, 32x32, 16x16, manifest)
│   ├── logo.svg          # Custom KP Monogram SVG
│   └── logo.png          # Fallback generated icon
├── src/
│   ├── components/       # Reusable UI modules (Hero.astro, Navbar.astro, Timeline.astro, etc.)
│   ├── layouts/          # The global wrapper (Layout.astro) containing the HTML <head> and orbs
│   ├── pages/            # File-based routing (index.astro, about.astro, projects.astro)
│   └── styles/
│       └── global.css    # Centralized stylesheet handling variables, utility classes, and animations
└── package.json
```

## 📫 Contact

Feel free to reach out via the [Contact Form](https://elvisofori.com/contact) (powered by Formspree), or dive straight into my featured works on the [Projects Page](https://elvisofori.com/projects).
