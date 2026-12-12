import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SpinningMedal from '../../frontend/src/components/SpinningMedal';

const renderMedal = (swiped: () => void = () => {}) => {
  // The carousel listens for swipes on an ancestor, the way react-bootstrap's Carousel does.
  const { container } = render(
    <div onTouchStart={swiped} onTouchMove={swiped} onTouchEnd={swiped}>
      <SpinningMedal src="/medal.png" alt="Move Goal medal" />
    </div>,
  );
  const medal = container.querySelector<HTMLElement>('.spinning-medal')!;
  const body = container.querySelector<HTMLElement>('.spinning-medal-body')!;
  return { medal, body };
};

describe('SpinningMedal', () => {
  it('keeps a finger dragging the medal from also swiping the carousel', () => {
    const swiped = vi.fn();
    const { medal } = renderMedal(swiped);

    for (const type of ['touchStart', 'touchMove', 'touchEnd'] as const) fireEvent[type](medal);

    expect(swiped).not.toHaveBeenCalled();
  });

  // jsdom's PointerEvent has no clientX, so send mouse events under the pointer event names.
  const pointer = (target: Element, type: string, clientX: number) =>
    fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));

  it('turns with a drag, then settles facing front once the spin ends', () => {
    const { medal, body } = renderMedal();

    pointer(medal, 'pointerdown', 100);
    pointer(medal, 'pointermove', 200);
    expect(body.style.transform).toBe('rotateY(90deg)');

    pointer(medal, 'pointerup', 200);
    expect(body).toHaveClass('is-settling');

    fireEvent.transitionEnd(body);
    expect(body).not.toHaveClass('is-settling');
    expect(body.style.transform).toBe('rotateY(0deg)');
    expect(screen.getByRole('img', { name: 'Move Goal medal' })).toBeInTheDocument();
  });
});
