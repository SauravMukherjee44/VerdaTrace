import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleDot,
  FileCheck2,
  FileSearch,
  Fingerprint,
  GitCompareArrows,
  Globe2,
  Layers3,
  MapPinned,
  Network,
  Radar,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  TimerReset,
  Trees,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { AMENDMENT_URL, FINAL_APPROVAL_URL } from "@/lib/demo-data";
import { CinematicHeroVideo } from "./CinematicHeroVideo";
import { FieldInspectionFeature } from "./FieldInspectionFeature";
import { ProductDeck } from "./ProductDeck";
import { SiteFooter, SiteHeader } from "./SiteHeader";
import "./obligation-trail.css";

const stages = [
  ["01", "Extract", "Obligations + citations", FileSearch],
  ["02", "Resolve", "Amendments + precedence", GitCompareArrows],
  ["03", "Link", "Evidence + geography", Network],
  ["04", "Assess", "Coverage + uncertainty", ScanSearch],
  ["05", "Act", "Inspection priorities", MapPinned],
] as const;

const moat = [
  {
    icon: GitCompareArrows,
    label: "Revision intelligence",
    title: "A living obligation graph",
    copy: "Conditions are versioned as a connected system. Replacements supersede old requirements without erasing their history.",
    signal: "Clause → revision → current duty",
  },
  {
    icon: Fingerprint,
    label: "Evidence provenance",
    title: "Traceability by construction",
    copy: "Every finding carries its document, page, clause, evidence links, model confidence, and reviewer state.",
    signal: "Zero uncited findings in the demo",
  },
  {
    icon: Radar,
    label: "Spatial readiness",
    title: "Honest geometry, useful gaps",
    copy: "Available boundaries and evidence are mapped. Missing geometry is a first-class risk signal—not a polygon the model invents.",
    signal: "KML + GeoJSON + Earth Engine roadmap",
  },
  {
    icon: ShieldCheck,
    label: "Bounded agency",
    title: "AI proposes. Experts decide.",
    copy: "Small agents produce structured handoffs while deterministic rules protect dates, quantities, revisions, and legal boundaries.",
    signal: "Consequential outputs require approval",
  },
] as const;

export function MarketingHome() {
  const fieldInspection = process.env.VERDATRACE_FIELD_INSPECTION === "true";
  return (
    <main className="enterprise-page marketing-home">
      <SiteHeader tone="cinematic" />

      <section className="cc-hero cc-cinematic-hero">
        <CinematicHeroVideo
          webmSrc="/videos/verdatrace-cinematic-hero.webm"
          mp4Src="/videos/verdatrace-cinematic-hero.mp4"
          posterSrc="/videos/verdatrace-cinematic-hero-poster.webp"
        />
        <div className="cc-cinematic-wash" />
        <div className="cc-hero-copy">
          <div className="cc-eyebrow">
            <span>
              <Sparkles size={13} />
            </span>
            Environmental obligation intelligence
          </div>
          <h1>
            Every ecological obligation,
            <br />
            <em>traceable.</em>
          </h1>
          <p>
            VerdaTrace turns environmental approvals, amendments, maps, and
            field evidence into source-cited obligations and prioritized
            action.
          </p>
          <div className="cc-hero-actions">
            <Link className="cc-cta-primary" href="/demo">
              Explore the live case <ArrowRight size={17} />
            </Link>
            <Link className="cc-cta-secondary" href={fieldInspection ? "#field-spotlight-moss" : "/research"}>
              {fieldInspection ? "See the voice workflow" : "Read the research"} <ArrowUpRight size={16} />
            </Link>
          </div>
          <div className="cc-hero-assurance">
            <span>
              <Check size={13} /> Clause-level citations
            </span>
            <span>
              <Check size={13} /> Live satellite view
            </span>
            <span>
              <Check size={13} /> Human-reviewed decisions
            </span>
            <span>
              <Check size={13} /> No fabricated geometry
            </span>
          </div>
        </div>

      </section>

      <section className="cc-product-stage">
        <div className="cc-context-bar cc-product-context">
          <span>Designed for evidence-heavy environmental workflows</span>
          <div>
            <strong>Forest clearance</strong>
            <i />
            <strong>Biodiversity offsets</strong>
            <i />
            <strong>Restoration finance</strong>
            <i />
            <strong>Infrastructure permits</strong>
          </div>
        </div>

        <div className="cc-product-stage-heading">
          <div>
            <span className="cc-overline light">The system behind the promise</span>
            <h2>From approval document to accountable action.</h2>
          </div>
          <div>
            <p>
              VerdaTrace connects every obligation to its source, revision
              history, spatial evidence, and reviewer decision.
            </p>
            <Link href="/demo">
              Explore the live case <ArrowRight size={16} />
            </Link>
          </div>
        </div>

        <div className="cc-product-stage-visual">
          <img
            src="/brand/verdatrace/hero-product-transparent.webp"
            width="1672"
            height="941"
            loading="lazy"
            decoding="async"
            alt="VerdaTrace obligation ledger connected to approval documents, amendment history, project mapping, inspection priorities, and human review."
          />
        </div>

        <div className="cc-product-proof-points">
          <article>
            <FileCheck2 size={17} />
            <strong>Source-cited obligations</strong>
            <span>Document, page, clause, and confidence remain attached.</span>
          </article>
          <article>
            <GitCompareArrows size={17} />
            <strong>Amendment-aware history</strong>
            <span>Current duties replace old clauses without erasing context.</span>
          </article>
          <article>
            <MapPinned size={17} />
            <strong>Live satellite evidence</strong>
            <span>Pan, zoom, and swipe between measured annual imagery.</span>
          </article>
          <article>
            <ShieldCheck size={17} />
            <strong>Human-reviewed decisions</strong>
            <span>Consequential findings remain proposals until approved.</span>
          </article>
        </div>
      </section>

      {fieldInspection && <FieldInspectionFeature variant="moss" />}

      <ProductDeck />

      <section className="cc-video-section" aria-labelledby="intro-video-title">
        <div className="cc-video-copy">
          <span className="cc-overline">Meet VerdaTrace</span>
          <h2 id="intro-video-title">
            See how ecological promises become traceable action.
          </h2>
          <p>
            A short introduction to the obligation ledger, amendment-aware
            reasoning, evidence mapping, and human review behind VerdaTrace.
          </p>
          <div className="cc-video-sound-note">
            <Volume2 size={18} />
            <span>
              <strong>This video includes audio.</strong>
              Press play and turn your sound on for the full introduction.
            </span>
          </div>
        </div>
        <div className="cc-video-frame">
          <div className="cc-video-frame-top">
            <span>
              <i /> VerdaTrace introduction
            </span>
            <small>Press play · sound on</small>
          </div>
          <video
            controls
            playsInline
            preload="metadata"
            poster="/media/verdatrace-introduction-poster.jpg"
            aria-label="VerdaTrace introductory video with audio"
          >
            <source
              src="/media/verdatrace-introduction.mp4"
              type="video/mp4"
            />
            Your browser does not support embedded video playback.
          </video>
        </div>
      </section>

      <section className="cc-problem-section">
        <div className="cc-section-intro">
          <span className="cc-overline">The accountability gap</span>
          <h2 className="cc-problem-headline">
            A promise is not proof.
            <br />
            <span>Make every obligation traceable.</span>
          </h2>
          <p>
            Reviewers reconstruct the same chain repeatedly—across long PDFs,
            later amendments, maps, inspection notes, and disconnected proof.
            The result is slow review and broad field work with little shared
            memory.
          </p>
        </div>
        <div className="cc-fracture-grid">
          <article>
            <span>01</span>
            <FileSearch size={23} />
            <h3>Conditions are buried</h3>
            <p>
              Quantities, deadlines, responsible parties, and locations sit
              across pages and annexures.
            </p>
            <small>Approval documents</small>
          </article>
          <article>
            <span>02</span>
            <GitCompareArrows size={23} />
            <h3>Amendments break continuity</h3>
            <p>
              Replacement clauses can remain active beside the wording they
              superseded.
            </p>
            <small>Revision drift</small>
          </article>
          <article>
            <span>03</span>
            <Layers3 size={23} />
            <h3>Evidence stays fragmented</h3>
            <p>
              Reports, notifications, field photos, and geometry have no common
              obligation index.
            </p>
            <small>Evidence silos</small>
          </article>
          <article>
            <span>04</span>
            <TimerReset size={23} />
            <h3>Inspections start too broad</h3>
            <p>
              Teams visit without a ranked set of unresolved, high-value
              verification questions.
            </p>
            <small>Review cost</small>
          </article>
        </div>
      </section>

      <section className="cc-platform-section" id="platform">
        <div className="cc-platform-heading">
          <div>
            <span className="cc-overline light">AI-native by design</span>
            <h2>
              Five focused agents handle the repetitive work. Your team keeps
              the judgment.
            </h2>
          </div>
          <p>
            Each agent performs one bounded task and produces a structured,
            inspectable handoff. Deterministic rules, source citations, and
            reviewers control the points where errors would matter most.
          </p>
        </div>
        <div className="cc-agentic-layer">
          <div className="cc-agentic-copy">
            <div className="cc-agentic-icon">
              <Sparkles size={20} />
            </div>
            <div>
              <span>Agentic operating layer</span>
              <h3>
                Ask VerdaTrace to find, explain, navigate, and prepare the next
                action.
              </h3>
              <p>
                VerdaTrace agents can investigate, navigate, filter, prepare
                tasks, and generate reports. Experts approve consequential
                findings.
              </p>
            </div>
          </div>
          <div className="cc-agentic-prompts" aria-label="Example agent requests">
            <span>Show obligations with missing evidence.</span>
            <span>Explain the current amendment.</span>
            <span>Open the highest-priority inspection tasks.</span>
            <span>Generate the branded project report.</span>
          </div>
        </div>
        <div className="cc-agent-pipeline">
          {stages.map(([number, title, copy, Icon], index) => (
            <article key={number}>
              <div className="cc-stage-icon">
                <Icon size={19} />
                <span>{number}</span>
              </div>
              <strong>{title}</strong>
              <p>{copy}</p>
              {index < stages.length - 1 && (
                <ChevronRight className="cc-stage-arrow" size={18} />
              )}
            </article>
          ))}
          <div className="cc-pipeline-line">
            <span />
          </div>
        </div>
        <section className="cc-platform-proof" aria-labelledby="obligation-trail-title">
          <div className="cc-proof-copy">
            <span className="cc-overline">Public forest clearance · Karnataka</span>
            <h3 id="obligation-trail-title">Follow a condition from amendment to field review.</h3>
            <p>
              A 9.54-hectare parcel was originally set aside for planting. An
              amendment required the same land to be conserved for natural growth
              and wildlife. VerdaTrace links both records so a reviewer can see
              what applies today and what needs to be checked.
            </p>
            <Link href="/demo/case-intelligence?workspaceTab=ledger">
              Open the obligation ledger <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
          <div className="cc-obligation-trail">
            <div className="cc-obligation-trail-heading">
              <MapPinned size={20} aria-hidden="true" />
              <div><strong>Condition 2</strong><span>9.54 ha · Non-forest land</span></div>
            </div>
            <ol>
              <li data-stage="original">
                <span className="cc-trail-icon"><FileCheck2 size={19} aria-hidden="true" /></span>
                <div>
                  <span className="cc-trail-state">Replaced · 15 May 2025</span>
                  <strong>Plant on the identified parcel</strong>
                  <a href={FINAL_APPROVAL_URL} target="_blank" rel="noopener">Final approval · Page 2 <ArrowUpRight size={14} aria-hidden="true" /></a>
                </div>
              </li>
              <li data-stage="current">
                <span className="cc-trail-icon"><GitCompareArrows size={19} aria-hidden="true" /></span>
                <div>
                  <span className="cc-trail-state">In force · 3 September 2025</span>
                  <strong>Conserve the parcel as wildlife habitat</strong>
                  <a href={AMENDMENT_URL} target="_blank" rel="noopener">Amendment · Page 1 <ArrowUpRight size={14} aria-hidden="true" /></a>
                </div>
              </li>
              <li data-stage="review">
                <span className="cc-trail-icon"><ScanSearch size={19} aria-hidden="true" /></span>
                <div>
                  <span className="cc-trail-state">Evidence gap</span>
                  <strong>Verify the amended parcel boundary</strong>
                  <p>The public review set has no verified boundary for this parcel.</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      </section>

      <section className="cc-moat-section">
        <div className="cc-section-intro compact">
          <span className="cc-overline">Why this compounds</span>
          <h2>A defensible intelligence layer for ecological obligations.</h2>
          <p>
            The product advantage is not document summarization. It is the
            accumulated graph connecting obligations, revisions, evidence,
            geography, decisions, and field outcomes.
          </p>
        </div>
        <div className="cc-moat-grid">
          {moat.map(({ icon: Icon, label, title, copy, signal }) => (
            <article key={title}>
              <div>
                <Icon size={21} />
                <span>{label}</span>
              </div>
              <h3>{title}</h3>
              <p>{copy}</p>
              <small>
                <CircleDot size={12} /> {signal}
              </small>
            </article>
          ))}
        </div>
      </section>

      <section className="cc-sector-section">
        <div className="cc-section-intro compact">
          <span className="cc-overline">One obligation model, many mandates</span>
          <h2>Start with forest clearance. Expand across nature risk.</h2>
        </div>
        <div className="cc-sector-grid">
          <article>
            <Trees size={22} />
            <span>01</span>
            <h3>Compensatory afforestation</h3>
            <p>Approval conditions, plantation evidence, and inspection planning.</p>
          </article>
          <article>
            <Globe2 size={22} />
            <span>02</span>
            <h3>Biodiversity offsets</h3>
            <p>Habitat commitments, monitoring plans, and outcome evidence.</p>
          </article>
          <article>
            <MapPinned size={22} />
            <span>03</span>
            <h3>Infrastructure permits</h3>
            <p>Location-bound mitigation duties across long project lifecycles.</p>
          </article>
          <article>
            <Network size={22} />
            <span>04</span>
            <h3>Nature-finance portfolios</h3>
            <p>Comparable evidence coverage across projects, partners, and sites.</p>
          </article>
        </div>
      </section>

      <section className="cc-research-cta">
        <div>
          <span className="cc-overline light">Research before rhetoric</span>
          <h2>Explore the methodology, limitations, and public source chain.</h2>
          <p>
            Read how the obligation ontology works, what the current benchmark
            does and does not prove, and where AlphaEarth and Dynamic World fit
            into the validation roadmap.
          </p>
        </div>
        <Link href="/research">
          Open the research room <ArrowUpRight size={18} />
        </Link>
      </section>

      <section className="cc-final-cta">
        <div className="cc-final-grid" />
        <div>
          <span className="cc-overline">Make the next inspection count</span>
          <h2>Bring one project. Leave with a traceable review plan.</h2>
          <p>
            Start with the public case or discuss a partner-reviewed pilot for
            your environmental workflow.
          </p>
        </div>
        <div>
          <Link className="cc-cta-primary" href="/demo">
            Explore the demo <ArrowRight size={17} />
          </Link>
          <Link className="cc-cta-secondary" href="/contact">
            Request a pilot
          </Link>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
