import { checkEntitlement, requestUpgrade } from './entitlements.ts';
import { setLevel } from './storage.ts';

export function canStudy(level) {
  return level !== 'Expert' || checkEntitlement('learn.expert');
}

export function chooseLevel(level, reportError) {
  if (!canStudy(level)) {
    requestUpgrade();
    return false;
  }
  try {
    setLevel(level);
    reportError('');
    return true;
  } catch (error) {
    reportError(error instanceof Error ? error.message : 'Could not save your level.');
    return false;
  }
}
