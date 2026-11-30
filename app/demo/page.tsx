import type { Metadata } from "next";
import Image from "next/image";
import { ArrowUpRight, Mic } from "lucide-react";
import { SiteFooter, SiteHeader } from "../SiteHeader";
import { DemoSectionLinks } from "./DemoSectionLinks";
import { demoProducts } from "../product-catalog";
import "./demo-products.css";

export const metadata: Metadata = {
  title: "Product Demos | VerdaTrace",
  description: "Watch the two-minute VerdaTrace walkthrough and explore the four live product demos.",
};

export default function DemoPage() {
  return (
    <>
      <SiteHeader demoContext />
      <main className="product-demos">
        <DemoSectionLinks />
        <div className="product-demos-inner">
          <section className="demo-walkthrough" aria-labelledby="demo-walkthrough-title">
            <div className="demo-walkthrough-copy">
              <span className="demo-walkthrough-kicker">Product walkthrough · 1 min 57 sec</span>
              <h1 id="demo-walkthrough-title">See VerdaTrace in action.</h1>
              <p>Follow a clearance amendment, compare satellite imagery, and turn the Karnapur watchlist into a field inspection draft.</p>
              <a className="demo-walkthrough-jump" href="#interactive-demos">Try the interactive products <span aria-hidden="true">↓</span></a>
            </div>
            <video
              className="demo-walkthrough-video"
              aria-label="VerdaTrace product walkthrough video"
              controls
              playsInline
              preload="metadata"
              poster="/media/demo/verdatrace-demo-poster.webp"
              width={1920}
              height={1080}
            >
              <source src="/media/demo/verdatrace-product-demo.mp4" type="video/mp4" />
              <a href="/media/demo/verdatrace-product-demo.mp4">Open the walkthrough video</a>
            </video>
          </section>
          <header className="product-demos-heading" id="interactive-demos">
            <h2>Explore VerdaTrace</h2>
            <p>Review the source documents, measure change on the map, and follow the decisions behind an environmental case.</p>
            <div className="product-demos-voice">
              <Mic size={16} aria-hidden="true" />
              <span>Voice Review in English, Hindi, and Hinglish</span>
            </div>
          </header>
          <div className="product-demos-grid">
            {demoProducts.map((product) => (
              <article className="product-demo-card" key={product.path}>
                <a
                  href={product.path}
                  target="_blank"
                  rel="noopener"
                  className="product-demo-launch"
                  aria-label={`Launch ${product.title} (opens in a new tab)`}
                >
                  <div className="product-demo-preview">
                    <Image
                      src={product.image}
                      alt=""
                      fill
                      sizes="(max-width: 699px) calc(100vw - 40px), (max-width: 1280px) 46vw, 600px"
                    />
                  </div>
                  <div className="product-demo-copy">
                    <h2>{product.title}</h2>
                    <p>{product.description}</p>
                    <span className="product-demo-link">
                      Open demo <ArrowUpRight size={16} aria-hidden="true" />
                    </span>
                  </div>
                </a>
              </article>
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
