/**
 * La documentation Swagger décrit toute la surface de l'API (routes, schémas,
 * authentification) : utile en développement, elle ne doit jamais être
 * exposée en production, où elle servirait de carte aux attaquants.
 */
export function shouldExposeApiDocs(nodeEnv: string | undefined): boolean {
  return nodeEnv !== 'production';
}
