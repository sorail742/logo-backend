import type { Notification } from '@prisma/client';
import type { NotificationType } from './notifications.service';

const TYPES: readonly NotificationType[] = [
  'INVITATION',
  'COMMENT',
  'EXPORT_READY',
  'LOW_CREDITS',
  'PAYMENT',
  'SITE_MESSAGE',
];

/**
 * Notification relue pour l'affichage : la charge utile est du JSON en base,
 * donc titre/texte bornés et lien interne seulement (un chemin de
 * l'application, jamais une adresse externe ou un schéma) — le front le pose
 * tel quel dans un lien. Type inconnu ramené à COMMENT, destinataire jamais
 * exposé.
 */
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';

export function internalHref(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length <= 500 &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\')
    ? value
    : null;
}

/** Notification (type AppNotification du front). */
export function toNotificationDto(notification: Notification) {
  const payload =
    notification.payload && typeof notification.payload === 'object'
      ? (notification.payload as Record<string, unknown>)
      : {};
  return {
    id:
      typeof notification.id === 'string' && notification.id.length <= 80
        ? notification.id
        : '',
    type: (TYPES as readonly string[]).includes(notification.type)
      ? (notification.type as NotificationType)
      : 'COMMENT',
    title: sliced(payload.title, 300),
    body: sliced(payload.body, 1000),
    href: internalHref(payload.href),
    readAt: notification.readAt ?? null,
    createdAt: notification.createdAt,
  };
}
