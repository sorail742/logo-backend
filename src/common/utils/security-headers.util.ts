import type { NextFunction, Request, Response } from 'express';

/** L'API ne doit jamais être encadrée : ni par le front, ni par un tiers. */
export const API_HELMET_OPTIONS = {
  contentSecurityPolicy: { directives: { frameAncestors: ["'none'"] } },
  frameguard: { action: 'deny' },
  // HTTPS imposé pendant un an, sous-domaines compris. Pas de `preload` :
  // l'inscription à la liste des navigateurs est quasi irréversible et
  // relève d'une décision sur le domaine définitif, pas du code.
  strictTransportSecurity: {
    maxAge: 31_536_000,
    includeSubDomains: true,
    preload: false,
  },
  // Réponses lisibles seulement depuis la même origine, de façon explicite
  // (pas seulement par défaut Helmet). Les fichiers publics destinés aux
  // sites publiés et aux kits relèvent l'en-tête en `cross-origin` dans
  // leur contrôleur, après ce middleware.
  crossOriginResourcePolicy: { policy: 'same-origin' },
  // Aucun Referer : les URL publiques (kit, BAT, invitation) portent un
  // jeton qui ne doit jamais repartir dans un en-tête, même en même origine.
  referrerPolicy: { policy: 'no-referrer' },
} as const;

/**
 * L'API ne sert que du JSON et des fichiers : aucune fonctionnalité du
 * navigateur (caméra, micro, géolocalisation, paiement, USB…) ne doit
 * pouvoir être activée depuis ses réponses, même embarquées ailleurs.
 * Helmet ne pose pas cet en-tête, on l'ajoute explicitement.
 */
export const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), serial=(), hid=(), display-capture=()';

export function permissionsPolicyMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  // Aucun fichier de politique cross-domain hérité (Flash/Acrobat) ne doit
  // autoriser un autre domaine à lire les réponses de l'API.
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  next();
}
