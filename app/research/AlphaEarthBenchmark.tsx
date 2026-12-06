import { ArrowUpRight, FileCheck2 } from "lucide-react";
import { alphaOpenUrl, alphaSnapshotUrl } from "@/lib/alphaearth";
import benchmark from "../../public/research/karnapur-alphaearth-benchmark.json";
import "./alphaearth-benchmark.css";

const ratings = ["useful", "borderline", "unsuitable"] as const;

export function AlphaEarthBenchmark() {
  return (
    <article className="alpha-benchmark" id="alphaearth-benchmark" aria-labelledby="alpha-benchmark-title">
      <header className="alpha-benchmark-heading">
        <span className="alpha-benchmark-context"><FileCheck2 size={16} aria-hidden="true" /> Karnapur · 2021 baseline</span>
        <h3 id="alpha-benchmark-title">AlphaEarth vs Dynamic World</h3>
        <p>Both rankings surfaced one useful reference in their top three. AlphaEarth ranked its useful match first. Dynamic World ranked its useful match third.</p>
      </header>
      <div className="alpha-benchmark-body">
        <div className="alpha-benchmark-summary">
          <table>
            <caption>Top-three ratings by ranking method</caption>
            <thead><tr><th scope="col">Method</th><th scope="col">Useful</th><th scope="col">Borderline</th><th scope="col">Unsuitable</th></tr></thead>
            <tbody>
              {benchmark.rankings.map(({ method, matches }) => (
                <tr key={method}><th scope="row">{method}</th>
                  {ratings.map((rating) => <td key={rating} data-rating={rating}>{matches.filter((match) => match.rating === rating).length} / {matches.length}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p>Each method ranked the same {benchmark.eligibleCount} eligible areas from {benchmark.candidateCount} candidates. AlphaEarth used annual embedding similarity. Dynamic World used distance between the nine mean land-cover class probabilities.</p>
        </div>
        <div className="alpha-benchmark-protocol">
          <h4>How the six sites were reviewed</h4>
          <p>One AI visual assessment rated the outlined 2021 Sentinel-2 images for visible cover mix and patch arrangement. Method labels were hidden until the ratings were saved. The match IDs and image checksums were verified against the published snapshot.</p>
          <p>These results describe one parcel. Human agreement, field suitability, and inspection time remain unmeasured.</p>
        </div>
      </div>
      <details>
        <summary>See all six ratings and source images</summary>
        <div className="alpha-benchmark-rows">
          {benchmark.rankings.map(({ method, matches }) => (
            <section key={method} aria-label={method + " ratings"}>
              <h4>{method}</h4>
              <ol>
                {matches.map((match) => <li key={match.referenceId}>
                  <strong>{match.site} · <span data-rating={match.rating}>{match.rating}</span></strong>
                  <p>{match.reason}</p>
                  <a href={alphaSnapshotUrl(benchmark.snapshotId, match.imagerySha256)}>View 2021 source image <ArrowUpRight size={13} aria-hidden="true" /></a>
                </li>)}
              </ol>
            </section>
          ))}
        </div>
      </details>
      <footer className="alpha-benchmark-links">
        <a href={alphaOpenUrl(benchmark.snapshotId, benchmark.baselineYear)}>Open the pinned comparison <ArrowUpRight size={15} aria-hidden="true" /></a>
        <a href="/research/karnapur-alphaearth-benchmark.json">View benchmark data <ArrowUpRight size={15} aria-hidden="true" /></a>
        <a href={alphaSnapshotUrl(benchmark.snapshotId, benchmark.targetImagerySha256)}>View the Karnapur baseline image <ArrowUpRight size={15} aria-hidden="true" /></a>
      </footer>
    </article>
  );
}
