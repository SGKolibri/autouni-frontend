import { describe, it, expect } from 'vitest';
import { isDeviceOnline } from '@utils/device';

describe('isDeviceOnline', () => {
  it('uses only the backend online flag', () => {
    expect(isDeviceOnline({ online: true })).toBe(true);
    expect(isDeviceOnline({ online: false })).toBe(false);
    expect(isDeviceOnline({})).toBe(false);
  });
});
