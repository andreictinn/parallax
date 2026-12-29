import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ExplainerSheet } from '../components/ExplainerSheet';

it('says that Tap-to-Explain text is unchecked AI background', () => {
  render(
    <ExplainerSheet
      explainer={{
        term: 'Berth',
        category: 'Trade',
        definition: 'Where a ship ties up.',
        why_it_matters: 'It limits loading.',
      }}
      onClose={() => {}}
    />,
  );
  expect(
    screen.getByText(/Background written by AI, not checked against sources/i),
  ).toBeInTheDocument();
});
