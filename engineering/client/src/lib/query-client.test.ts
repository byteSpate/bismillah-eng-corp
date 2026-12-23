import { QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from './query-client';

/** A list whose answers the test releases by hand, so one can arrive after a save. */
function slowList() {
  const answers: ((value: string) => void)[] = [];
  const queryFn = () => new Promise<string>((resolve) => answers.push(resolve));
  return { answers, queryFn };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('createQueryClient', () => {
  it('a save during the first load of a list loads it again, and the older answer is dropped', async () => {
    const client = createQueryClient();
    const { answers, queryFn } = slowList();
    const observer = new QueryObserver(client, { queryKey: ['expenses', 'list'], queryFn });
    const stop = observer.subscribe(() => undefined);

    const refreshed = client.invalidateQueries({ queryKey: ['expenses'] });
    await settle();
    expect(answers).toHaveLength(2);
    answers[0]?.('Active');
    answers[1]?.('Voided');
    await refreshed;
    expect(observer.getCurrentResult().data).toBe('Voided');
    stop();
  });

  it('leaves the first load of other data alone', async () => {
    const client = createQueryClient();
    const { answers, queryFn } = slowList();
    const observer = new QueryObserver(client, { queryKey: ['customers'], queryFn });
    const stop = observer.subscribe(() => undefined);

    await client.invalidateQueries({ queryKey: ['expenses'] });
    expect(answers).toHaveLength(1);
    answers[0]?.('Rahim');
    await settle();
    expect(observer.getCurrentResult().data).toBe('Rahim');
    stop();
  });
});
