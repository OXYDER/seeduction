/** Un avatar est soit une image envoyée au site, soit l'un des dessins fournis avec lui : jamais une adresse extérieure. */
export function isAvatarUrl(url: string): boolean {
  return /^\/api\/covers\/[\w.-]+$/.test(url) || /^\/avatars\/[a-z0-9]+\.png$/.test(url);
}
