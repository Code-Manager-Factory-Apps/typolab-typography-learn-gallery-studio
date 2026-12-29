export const FEATURES = {
  'studio.export': { free: true },
  'studio.uploadFont': { free: true },
  'learn.expert': { free: true },
  'gallery.all': { free: true },
} as const;

export function checkEntitlement(key: keyof typeof FEATURES): boolean {
  return FEATURES[key].free;
}

export function requestUpgrade(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('typolab:upgrade'));
  }
}
