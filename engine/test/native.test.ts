import { expect, it } from 'vitest';
import { isNative, safeName } from '../dev/native';

it('is not native outside the iOS shell', () => expect(isNative()).toBe(false));

it('keeps file names inside one folder', () => {
  expect(safeName('a/b:c*d?.vishar')).toBe('a-b-c-d-.vishar');
  expect(safeName('../..')).toBe('-..');
  expect(safeName('')).toBe('vishar');
});
