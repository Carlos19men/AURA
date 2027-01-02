import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MessageMarkdown } from './MessageMarkdown';

afterEach(() => {
  cleanup();
});

describe('MessageMarkdown', () => {
  it('should render inline katex when content contains single-dollar formulas', () => {
    const { container } = render(
      <MessageMarkdown content="Force is $F = m a$ for a mass of $4\text{ kg}$." />,
    );

    expect(container.querySelectorAll('.katex')).toHaveLength(2);
    expect(container.querySelector('.katex-display')).toBeNull();
  });

  it('should render katex-display when content has a standalone double-dollar line', () => {
    const { container } = render(<MessageMarkdown content="$$F = m a$$" />);

    expect(container.querySelector('.katex-display')).not.toBeNull();
  });

  it('should keep currency amounts as plain text when dollars are followed by digits', () => {
    const text = 'cuesta $20 y luego $30';
    const { container } = render(<MessageMarkdown content={text} />);

    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toBe(text);
  });

  it('should not throw when LaTeX input is invalid', () => {
    expect(() => {
      render(<MessageMarkdown content="Invalid $$\frac{1}{$$ math" />);
    }).not.toThrow();
  });

  it.each(['Entre $20-$30 o US$ 5.', 'Son US$5 y US$10 hoy.'])(
    'should keep "%s" as text when the dollars are currency',
    (text) => {
      const { container } = render(<MessageMarkdown content={text} />);

      expect(container.querySelector('.katex')).toBeNull();
      expect(container.textContent).toBe(text);
    },
  );

  it('should render display math when the formula is inside a blockquote', () => {
    const { container } = render(<MessageMarkdown content="> $$v = d$$" />);

    expect(container.querySelector('blockquote .katex-display')).not.toBeNull();
  });

  it('should leave code untouched when a fenced block contains dollars', () => {
    const { container } = render(<MessageMarkdown content={'```\n$$x$$\n$y$\n```'} />);

    expect(container.querySelector('code')?.textContent).toBe('$$x$$\n$y$\n');
  });

  it.each([
    ['Con \\(a+b\\) fin.', '.katex', 1],
    ['\\[c+d\\]', '.katex-display', 1],
    ['\\[\nc+d\n\\]', '.katex-display', 1],
    ['> \\[\n> c+d\n> \\]', 'blockquote .katex-display', 1],
    ['Fuente \\[1\\] y `\\(x\\)`.', '.katex', 0],
  ])('should render %j when it uses bracket delimiters', (content, selector, count) => {
    const { container } = render(<MessageMarkdown content={content} />);

    expect(container.querySelectorAll(selector)).toHaveLength(count);
  });

  it('should render the dollar sign when the formula escapes it', () => {
    const { container } = render(<MessageMarkdown content="Cuesta $\$20$ hoy." />);

    expect(container.querySelector('annotation')?.textContent).toBe('\\$20');
  });
});
