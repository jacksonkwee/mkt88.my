import { rewriteHtml, stripAdHtml } from "./site-paths";
import { sanitizeResultHtml } from "../../../../lib/sanitize-result-html.mjs";
import LiveResults from "./LiveResults";
import DirectTopAd from "./DirectTopAd";

/**
 * Renders a captured page-content snapshot (innerHTML of the original
 * `main .container .col-sm-12`) verbatim with asset URLs localised.
 */
export default function SnapshotPage({ html, hideLogos }: { html: string; hideLogos?: boolean }) {
  const safe = rewriteHtml(html);
  const rowStart = safe.indexOf('<div id="row">');
  let content = rowStart >= 0 ? safe.slice(rowStart) : safe;
  const descIdx = content.indexOf('<div class="description">');
  if (descIdx >= 0) content = content.slice(0, descIdx);
  content = sanitizeResultHtml(stripAdHtml(content));
  return (
    <main className={"container flex-shrink-0" + (hideLogos ? " mkt-hide-card-logos" : "")}>
      <div className="row">
        <div className="col-sm-12">
          <DirectTopAd />
          {/* The inline boot script fills this captured board before hydration. */}
          <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: content }} />
        </div>
      </div>
      <LiveResults />
    </main>
  );
}
