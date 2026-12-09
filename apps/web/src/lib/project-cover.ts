export const maxCoverBytes = 4 * 1024 * 1024;
export const maxStoredCoverBytes = 5 * 1024 * 1024;
export const coverSizeLabel = '4 MiB';
export const coverAccept = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

export function coverExtension(name: string) {
  return name.split('.').at(-1)?.toLowerCase() ?? '';
}

export function projectCoverUrl(id: string, path: string | null | undefined) {
  return path ? `/api/v1/projects/${id}/cover?v=${encodeURIComponent(path.split('/').at(-1) ?? '')}` : undefined;
}
