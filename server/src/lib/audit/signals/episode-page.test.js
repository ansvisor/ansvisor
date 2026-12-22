import { describe, it, expect } from 'vitest';
import * as cheerio from 'cheerio';
import { episodePage } from './content.js';
import { jsonLdRelevance } from './structure.js';

function ctxFromHtml(html) {
  const $ = cheerio.load(html);
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  return {
    url: 'https://example.com/episodes/42',
    origin: 'https://example.com',
    protocol: 'https',
    statusCode: 200,
    html,
    htmlBytes: Buffer.byteLength(html, 'utf8'),
    $,
    text,
    wordCount: text ? text.split(/\s+/).length : 0,
    robotsTxt: null,
    llmsTxt: null,
    now: Date.UTC(2026, 0, 1),
  };
}

const TRANSCRIPT_BODY = `
  <p><strong>Maya Chen:</strong> Welcome back to the studio. Today we are talking through how search crawlers and language models actually read audio and video pages when there is no text on the page to quote directly.</p>
  <p><strong>Liam Ortiz:</strong> Thanks for having me, Maya. The biggest gap we see across podcast sites is that teams upload an audio file, write a two-sentence summary, and leave forty minutes of real detail trapped inside an MP3.</p>
  <p><strong>Maya Chen:</strong> Right, and when you publish a clean transcript with chapter timestamps and speaker labels, people can skim the conversation and engines can cite the exact claim with confidence.</p>
`;

describe('episode-page signal (#3536)', () => {
  it('returns na on regular articles and pages that merely embed a video', () => {
    const article = ctxFromHtml(`
      <html><body><main><article>
        <h1>How to brew coffee</h1>
        <p>Grind fresh beans and pour hot water slowly.</p>
        <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
      </article></main></body></html>
    `);
    expect(episodePage.evaluate(article)).toEqual({
      status: 'na',
      score: null,
      evidence: { reason: 'not an episode page' },
    });

    const shortVideo = ctxFromHtml(`
      <html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: 'Quick product teaser',
        duration: 'PT1M45S',
      })}</script></head><body><main><h1>Product overview</h1><p>Short demo clip.</p></main></body></html>
    `);
    expect(episodePage.evaluate(shortVideo).status).toBe('na');
  });

  it('passes on a podcast episode with PodcastEpisode markup, transcript, chapters and speakers', () => {
    const html = `
      <html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'PodcastEpisode',
        name: 'Episode 42: Making Audio Quotable',
        datePublished: '2026-11-10',
        associatedMedia: {
          '@type': 'MediaObject',
          contentUrl: 'https://cdn.example.com/ep42.mp3',
        },
      })}</script></head><body><main><article>
        <h1>Episode 42: Making Audio Quotable</h1>
        <audio controls src="https://cdn.example.com/ep42.mp3"></audio>
        <h2>Chapters</h2>
        <ul><li>00:00 Intro</li><li>05:15 Why transcripts matter</li><li>18:40 Markup details</li></ul>
        <h2>Transcript</h2>
        ${TRANSCRIPT_BODY}
      </article></main></body></html>
    `;
    const ctx = ctxFromHtml(html);
    const res = episodePage.evaluate(ctx);
    expect(res.status).toBe('pass');
    expect(res.score).toBe(1);
    expect(res.evidence).toEqual({
      episodeKind: 'podcast',
      hasTranscript: true,
      hasChapters: true,
      hasSpeakers: true,
      podcastMarkupComplete: true,
      missingPodcastFields: [],
    });
    expect(jsonLdRelevance.evaluate(ctx).status).toBe('pass');
  });

  it('fails on a bare podcast player page with no transcript, chapters or markup', () => {
    const html = `
      <html><body><main>
        <h1>Episode 43</h1>
        <iframe src="https://open.spotify.com/embed/episode/4rOoJ6Egrf8K2IrywzwOMk"></iframe>
        <p>Listen to our latest conversation.</p>
      </main></body></html>
    `;
    const res = episodePage.evaluate(ctxFromHtml(html));
    expect(res.status).toBe('fail');
    expect(res.score).toBe(0);
    expect(res.evidence.episodeKind).toBe('podcast');
    expect(res.evidence.hasTranscript).toBe(false);
    expect(res.evidence.hasChapters).toBe(false);
    expect(res.evidence.podcastMarkupComplete).toBe(false);
    expect(res.evidence.missingPodcastFields).toContain('PodcastEpisode');
  });

  it('warns when a podcast page has a transcript and chapters but incomplete PodcastEpisode markup', () => {
    const html = `
      <html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'PodcastEpisode',
        name: 'Episode 44',
      })}</script></head><body><main>
        <h1>Episode 44</h1>
        <p>00:00 Welcome, 12:30 Deep dive</p>
        <h2>Transcript</h2>
        ${TRANSCRIPT_BODY}
      </main></body></html>
    `;
    const res = episodePage.evaluate(ctxFromHtml(html));
    expect(res.status).toBe('warn');
    expect(res.score).toBe(0.5);
    expect(res.evidence.hasTranscript).toBe(true);
    expect(res.evidence.hasChapters).toBe(true);
    expect(res.evidence.podcastMarkupComplete).toBe(false);
    expect(res.evidence.missingPodcastFields).toEqual(['datePublished', 'associatedMedia']);
  });

  it('evaluates long VideoObject episode pages using Clip chapters and transcript', () => {
    const completeVideo = ctxFromHtml(`
      <html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: 'Full Engineering Talk',
        duration: 'PT28M10S',
        hasPart: [
          { '@type': 'Clip', name: 'Intro', startOffset: 0 },
          { '@type': 'Clip', name: 'Architecture', startOffset: 420 },
        ],
      })}</script></head><body><main>
        <h1>Full Engineering Talk</h1>
        <section class="episode-transcript">${TRANSCRIPT_BODY}</section>
      </main></body></html>
    `);
    const passRes = episodePage.evaluate(completeVideo);
    expect(passRes.status).toBe('pass');
    expect(passRes.score).toBe(1);
    expect(passRes.evidence).toEqual({
      episodeKind: 'video',
      hasTranscript: true,
      hasChapters: true,
      hasSpeakers: true,
    });

    const bareVideo = ctxFromHtml(`
      <html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: 'Unannotated Webinar',
        duration: 'PT45M',
      })}</script></head><body><main>
        <h1>Unannotated Webinar</h1>
        <p>Watch the recording above.</p>
      </main></body></html>
    `);
    const failRes = episodePage.evaluate(bareVideo);
    expect(failRes.status).toBe('fail');
    expect(failRes.score).toBe(0);
    expect(failRes.evidence.hasTranscript).toBe(false);
    expect(failRes.evidence.hasChapters).toBe(false);
  });
});
