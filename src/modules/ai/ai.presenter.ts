import type { AiStatus } from './ai-status.service';

/**
 * Diagnostic IA relu avant envoi : mêmes bornes que le service. Un
 * fournisseur inconnu retombe en démonstration, et rien n'est « configuré »
 * hors fournisseur groq avec un vrai booléen — jamais un badge IA réelle
 * accordé sur une valeur mal typée, ni un champ de plus (aucun secret).
 */
export function toAiStatusDto(raw: unknown): AiStatus {
  const status =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const provider = status.provider === 'groq' ? 'groq' : 'mock';
  const configured = (value: unknown) =>
    provider === 'groq' &&
    !!value &&
    typeof value === 'object' &&
    (value as Record<string, unknown>).configured === true;
  return {
    provider,
    groq: { configured: configured(status.groq) },
    cloudflare: { configured: configured(status.cloudflare) },
  };
}
