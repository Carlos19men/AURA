import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TabPanel, Tabs } from './Tabs';

const OPTIONS = [
  { id: 'first', label: 'Primera' },
  { id: 'second', label: 'Segunda' },
] as const;

function Harness() {
  const [active, setActive] = useState<'first' | 'second'>('first');
  return (
    <>
      <Tabs label="Secciones" options={OPTIONS} active={active} onChange={setActive} />
      <TabPanel id="first" active={active}>
        <input aria-label="Borrador" />
      </TabPanel>
      <TabPanel id="second" active={active}>
        Contenido dos
      </TabPanel>
    </>
  );
}

describe('Tabs', () => {
  afterEach(cleanup);

  it('should show only the active panel and keep the draft of the hidden one', () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'a medias' } });

    fireEvent.click(screen.getByRole('tab', { name: 'Segunda' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('tabpanel', { name: 'Segunda' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Primera' }));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('a medias');
  });

  it('should move the selection and the focus with the arrow keys, wrapping around', () => {
    render(<Harness />);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Primera' }), { key: 'ArrowLeft' });

    const second = screen.getByRole('tab', { name: 'Segunda' });
    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(second);
  });
});
