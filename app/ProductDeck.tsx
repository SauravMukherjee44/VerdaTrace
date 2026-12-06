import { ArrowUpRight, Check } from "lucide-react";
import { ProductCardImage } from "./ProductCardImage";
import { demoProducts, researchProduct } from "./product-catalog";
import "./product-deck.css";

export function ProductDeck() {
  const pilot = process.env.VERDATRACE_ALPHAEARTH === "true";
  const cards = [...demoProducts, pilot ? {
    ...researchProduct,
    useCase: "Public research pilot",
    description: "Compare Karnapur with similar areas and open the underlying satellite evidence for field review.",
    path: "/demo/earth-intelligence#alphaearth-comparison",
    action: "Open the Karnapur comparison",
  } : researchProduct];
  return (
    <section className="cc-products-section cc-product-showcase" id="products" aria-labelledby="product-showcase-heading">
      <div className="cc-products-heading">
        <div>
          <span className="cc-overline">VerdaTrace products</span>
          <h2 id="product-showcase-heading">From clearance to field review</h2>
        </div>
        <p>Trace the conditions that apply, check what changed on the ground, and prepare the next action.</p>
      </div>
      <nav className="cc-deck-index" aria-label="Jump to a product">
        {cards.map((product) => <a key={product.id} href={`#product-${product.id}`}>{product.id === "alpha" ? "AlphaEarth research" : product.title}</a>)}
      </nav>
      <p className="cc-deck-swipe">Swipe to explore the products</p>
      <div className="cc-product-deck">
        {cards.map((product) => (
          <article className="cc-deck-card" data-product={product.id} id={`product-${product.id}`} key={product.id} aria-labelledby={`product-title-${product.id}`}>
            <div className="cc-deck-copy">
              <span className="cc-deck-use-case">{product.useCase}</span>
              <h3 id={`product-title-${product.id}`}>{product.title}</h3>
              <p>{product.description}</p>
              <ul>{product.features.map((feature) => <li key={feature}><Check size={15} aria-hidden="true" /> {feature}</li>)}</ul>
              <a className="cc-deck-action" href={product.path} target={product.id === "alpha" ? undefined : "_blank"} rel={product.id === "alpha" ? undefined : "noopener"}>
                {product.action} <ArrowUpRight size={17} aria-hidden="true" />
              </a>
            </div>
            <div className="cc-deck-window">
              <div className="cc-deck-window-bar">
                <span className="cc-deck-window-dots" aria-hidden="true"><i /><i /><i /></span>
                <a href={product.path} aria-label={product.action} tabIndex={-1}>
                  verdatrace.com{product.path.split("#")[0]}
                </a>
              </div>
              <ProductCardImage src={product.image} alt={product.alt} label={product.previewLabel} signal={product.signal} actionHref={product.path} actionLabel={product.action} fullPreview={"fullPreview" in product} />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
