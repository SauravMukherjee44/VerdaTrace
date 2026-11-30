import type { Metadata } from "next";
import Image from "next/image";
import { ArrowUpRight, Mic } from "lucide-react";
import { SiteFooter, SiteHeader } from "../SiteHeader";
import { DemoSectionLinks } from "./DemoSectionLinks";
import { demoProducts } from "../product-catalog";
import "./demo-products.css";

export const metadata: Metadata = {
  title: "Product Demos | VerdaTrace",
  description: "Explore Voice Review, live spatial evidence, and approved workflows.",
};

export default function DemoPage() {
  return (
    <>
      <SiteHeader demoContext />
      <main className="product-demos">
        <DemoSectionLinks />
        <div className="product-demos-inner">
          <header className="product-demos-heading">
            <h1>Explore VerdaTrace</h1>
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
