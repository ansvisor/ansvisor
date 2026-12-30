import { expect, it } from 'vitest';
import { amountOf, recipientOf } from './purchase-requests';

it('takes whole amounts only', () => {
  expect(amountOf('500')).toBe(500);
  for (const text of ['', ' ', '0', '-5', '1.5', 'many', '1000001'])
    expect(amountOf(text)).toBeNull();
});

it("takes the team's own addresses only", () => {
  expect(recipientOf(' Ops@Ansvisor.com ')).toBe('ops@ansvisor.com');
  expect(recipientOf('a.b@empler.ai')).toBe('a.b@empler.ai');
  for (const text of [
    'a@gmail.com',
    'a@notansvisor.com',
    'a@ansvisor.com.evil.test',
    'a@evil.test,b@ansvisor.com',
    '@ansvisor.com',
    'ansvisor.com',
  ])
    expect(recipientOf(text)).toBeNull();
});
