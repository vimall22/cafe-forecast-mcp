// The README quotes figures from the snapshot; keep them in step, and keep the
// public pages free of dashes used as punctuation.
import { describe, expect, it } from 'vitest';
import { snapshot } from '../src/snapshot.js';
import { readText } from './helpers.js';

const readme = readText('README.md');

describe('docs', () => {
  it("the README's worked example and accuracy figures are the snapshot's", () => {
    expect(readme).toContain(snapshot.scopes['wickerlamp-pier']!.days[3]!.why);
    expect(snapshot.overview.accuracyLine).toContain(`off by ${snapshot.scopes.chain!.backtest.typicalErrorLabel}`);
    const shops = snapshot.overview.accuracyLine.match(/single shops' by (\d+% to \d+%)/)![1]!;
    expect(readme).toContain(`off by ${snapshot.scopes.chain!.backtest.typicalErrorLabel} in aggregate (sales-weighted absolute error), and single shops' by ${shops}`);
    expect(readme).toContain(snapshot.week.label.replace(' Oct to ', ' to '));
  });

  it('the README names every shop and area', () => {
    for (const s of snapshot.shops) expect(readme).toContain(s.name);
    for (const a of snapshot.areas) expect(readme).toContain(a.name);
  });

  it('the public pages use no em or en dashes', () => {
    for (const f of ['README.md', 'CLAUDE.md', 'AGENTS.md', 'public/index.html', 'LICENSE']) {
      expect(readText(f), f).not.toMatch(/[\u2013\u2014]/);
    }
  });
});
