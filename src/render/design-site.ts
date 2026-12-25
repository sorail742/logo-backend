import { renderDesignPage } from './design';
import type { DesignDoc } from './design-doc';
import { escapeXml } from './svg';

/**
 * Site web depuis le Studio : la création publiée devient une vraie page web
 * responsive, incluse sans mur payant. Chaque page visible du document est
 * une section pleine largeur (SVG serveur autonome, texte en tracés, liens
 * des éléments cliquables), navigation par ancres quand il y a plusieurs
 * pages, aucun JavaScript requis, fond propre crème et accent vert Marka.
 * Rien n'est inventé : le titre est le nom de la création, la description
 * le premier texte réel du document quand il existe.
 */
export function designSiteDescription(doc: DesignDoc): string {
  for (const page of doc.pages) {
    if (page.hidden) continue;
    for (const el of page.elements) {
      if (el.type !== 'text' || el.hidden) continue;
      const text = el.text.replace(/\s+/g, ' ').trim();
      if (text.length >= 12) return text.slice(0, 180);
    }
  }
  return '';
}

export function buildDesignSiteHtml(name: string, doc: DesignDoc): string {
  const title = name.trim().slice(0, 120) || 'Création Marka';
  const description = designSiteDescription(doc);
  const visible = doc.pages
    .map((page, index) => ({ page, index }))
    .filter(({ page }) => !page.hidden);
  const pages = visible.length ? visible : [{ page: doc.pages[0], index: 0 }];
  const nav =
    pages.length > 1
      ? `<nav aria-label="Pages">${pages
          .map(
            ({ page }, i) =>
              `<a href="#page-${i + 1}">${escapeXml(page.name?.trim().slice(0, 40) || `Page ${i + 1}`)}</a>`,
          )
          .join('')}</nav>`
      : '';
  const sections = pages
    .map(({ index }, i) => {
      const svg = renderDesignPage(doc, index).replace(
        /^<svg /,
        `<svg role="img" aria-label="${escapeXml(title)} page ${i + 1}" `,
      );
      return `<section id="page-${i + 1}">${svg}</section>`;
    })
    .join('');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeXml(title)}</title>
${description ? `<meta name="description" content="${escapeXml(description)}">` : ''}
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeXml(title)}">
${description ? `<meta property="og:description" content="${escapeXml(description)}">` : ''}
<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:#fbfaf6;color:#14231b;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
nav{position:sticky;top:0;z-index:2;display:flex;gap:8px;flex-wrap:wrap;justify-content:center;padding:12px 16px;background:rgba(255,255,255,.94);border-bottom:1px solid #e7e2d4}
nav a{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:999px;background:#fff;border:1px solid #d8d2c0;color:#065f46;font-weight:700;text-decoration:none}
nav a:hover,nav a:focus-visible{background:#ecfdf5;outline:3px solid #f59e0b;outline-offset:2px}
main{max-width:1100px;margin:0 auto;padding:20px 14px 8px;display:grid;gap:22px}
section{background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 18px 45px rgba(20,35,27,.12);scroll-margin-top:84px}
section svg{display:block;width:100%;height:auto}
footer{padding:22px 16px 34px;text-align:center;color:#5b6b60;font-size:15px}
footer strong{color:#065f46}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
</style>
</head>
<body>
${nav}
<main>${sections}</main>
<footer>Créé avec <strong>Marka</strong>, le Studio des commerçants et créateurs en Guinée.</footer>
</body>
</html>`;
}
