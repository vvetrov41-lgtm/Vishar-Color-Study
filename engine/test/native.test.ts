import { expect, it, vi } from 'vitest';
import { isNative, laterPerId, safeName } from '../dev/native';

it('is not native outside the iOS shell', () => expect(isNative()).toBe(false));

it('keeps file names inside one folder', () => {
  expect(safeName('a/b:c*d?.vishar')).toBe('a-b-c-d-.vishar');
  expect(safeName('../..')).toBe('-..');
  expect(safeName('')).toBe('vishar');
});

it('backs up once after a burst of changes, at once on flush, and never drops another project', () => {
  vi.useFakeTimers();
  const ran: string[] = [];
  const later = laterPerId((id) => ran.push(id), 3000);
  later.schedule('a');
  vi.advanceTimersByTime(2000);
  later.schedule('a');
  vi.advanceTimersByTime(2999);
  expect(ran).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(ran).toEqual(['a']);
  later.schedule('a');
  later.schedule('b');
  expect(ran).toEqual(['a', 'a']);
  later.flush();
  later.flush();
  vi.advanceTimersByTime(5000);
  expect(ran).toEqual(['a', 'a', 'b']);
  vi.useRealTimers();
});
