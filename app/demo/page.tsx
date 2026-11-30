import type { Metadata } from "next";
import Image from "next/image";
import { SiteFooter, SiteHeader } from "../SiteHeader";
import { DemoSectionLinks } from "./DemoSectionLinks";
import "./demo-products.css";

export const metadata: Metadata = {
  title: "Product Demos | VerdaTrace",
  description: "Explore Voice Review, live spatial evidence, and approved workflows.",
};

const products = [
  {
    title: "Case Intelligence",
    label: "Voice Review",
    description: "Speak through a real environmental case. Compare approvals, check the evidence ledger, and assign missing evidence.",
    image: "/media/products/case-intelligence-product.webp",
    path: "/demo/case-intelligence",
  },
  {
    title: "Spatial Evidence",
    label: "Land-cover analysis",
    description: "Compare satellite observations across years and review confidence and coverage for a parcel.",
    image: "/media/products/spatial-evidence-v2.jpg",
    path: "/demo/spatial-evidence",
  },
  {
    title: "Workflow Orchestrator",
    label: "Reviewed operations",
    description: "Follow a case from analysis to final review and inspect the approval decisions along the way.",
    image: "/media/products/workflow-orchestrator.jpg",
    path: "/demo/workflows",
  },
] as const;

export default function DemoPage() {
  return (
    <>
      <SiteHeader demoContext />
      <main className="product-demos">
        <DemoSectionLinks />
        <header className="product-demos-heading">
          <h1>Explore VerdaTrace</h1>
          <p>Review the documents behind a decision, examine a parcel, or follow a case through approval.</p>
        </header>
        <div className="product-demos-grid">
          {products.map((product) => (
            <article className="product-demo-card" key={product.path}>
              <a href={product.path} target="_blank" rel="noopener" tabIndex={-1} aria-hidden="true">
                <Image src={product.image} alt="" width={1320} height={800} sizes="(max-width: 760px) 100vw, 65vw" />
              </a>
              <div>
                <span>{product.label}</span>
                <h2>{product.title}</h2>
                <p>{product.description}</p>
                <a href={product.path} target="_blank" rel="noopener" className="product-demo-link">
                  Launch {product.title}<span className="product-demo-new-tab"> (opens in a new tab)</span>
                </a>
              </div>
            </article>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
