import sanitizeHtml from "sanitize-html";

const ALLOWED_TAGS = [
  "a", "b", "br", "center", "col", "colgroup", "div", "em", "font", "hr",
  "i", "img", "li", "ol", "p", "section", "small", "span", "strong",
  "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
];

const ALLOWED_ATTRIBUTES = {
  "*": ["id", "class", "title", "role", "aria-label", "data-id", "data-letter", "data-start", "data-end"],
  a: ["href", "rel"],
  col: ["span", "width"],
  colgroup: ["span"],
  img: ["src", "alt", "width", "height", "loading", "decoding"],
  table: ["width"],
  td: ["colspan", "rowspan", "scope", "width"],
  th: ["colspan", "rowspan", "scope", "width"],
};

/**
 * Allowlist only inert result-card markup. IDs, styles, scripts, forms,
 * frames, embedded objects, SVG/MathML, event attributes, and executable URL
 * schemes are deliberately excluded.
 */
export function sanitizeResultHtml(html) {
  return sanitizeHtml(String(html || ""), {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedClasses: { "*": [/^[a-z0-9_-]+$/i] },
    allowedSchemes: ["https"],
    allowedSchemesByTag: { a: ["https"], img: ["https"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    enforceHtmlBoundary: true,
    parseStyleAttributes: false,
    transformTags: {
      a(tagName, attribs) {
        return { tagName, attribs: { ...attribs, rel: "noopener noreferrer" } };
      },
      img(tagName, attribs) {
        return { tagName, attribs: { ...attribs, loading: "lazy", decoding: "async" } };
      },
    },
  });
}
