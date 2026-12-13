import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { SHOWCASE_URL } from '../../frontend/src/api/showcase';
import TestVideo from '../../frontend/src/components/TestVideo';
import sample from '../e2e/support/showcase.sample.json';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('TestVideo', () => {
  it('shows the daily recording from GitHub Pages, downloading nothing until played', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(sample));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<TestVideo />, { wrapper: MemoryRouter });

    expect(await screen.findByText(/5 of 5 passed/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`${SHOWCASE_URL}showcase.json`, expect.anything());
    // Only the poster until play is pressed: no video element, so no browser can fetch the video.
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('img')).toHaveAttribute('src', `${SHOWCASE_URL}poster.jpg`);

    fireEvent.click(screen.getByRole('button', { name: /Play the recording/ }));
    const video = container.querySelector('video')!;
    expect(video).toHaveAttribute('src', `${SHOWCASE_URL}showcase.webm`);
    expect(video).toHaveAttribute('poster', `${SHOWCASE_URL}poster.jpg`);
    expect(video.autoplay).toBe(true);
    expect(video.muted).toBe(true);
    expect(screen.getAllByRole('listitem')).toHaveLength(sample.tests.length);
  });

  it('says when a test in the recording failed', async () => {
    const tests = sample.tests.map((t, i) => (i === 2 ? { ...t, status: 'failed' } : t));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...sample, tests })));
    render(<TestVideo />, { wrapper: MemoryRouter });
    expect(await screen.findByText(/4 of 5 passed/)).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'failed' })).toHaveLength(1);
  });

  it('keeps its space and explains when there is no recording yet', { tags: ['negative'] }, async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: 'not found' }, 404)));
    const { container } = render(<TestVideo />, { wrapper: MemoryRouter });
    expect(await screen.findByText('The recording appears after the next daily test run.')).toBeInTheDocument();
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('.test-video-stage')).not.toBeNull();
  });

  it('never loads a video from anywhere but the report folder', { tags: ['negative', 'security'] }, async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...sample, video: 'https://evil.example/x.webm' })));
    const { container } = render(<TestVideo />, { wrapper: MemoryRouter });
    expect(await screen.findByText('The recording appears after the next daily test run.')).toBeInTheDocument();
    expect(container.querySelector('video, img')).toBeNull();
  });
});
