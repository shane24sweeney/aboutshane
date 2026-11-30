import { describe, expect, it } from 'vitest';
import template from '../../infra/template.yaml?raw';

// Runs the CloudFront Function exactly as written in infra/template.yaml (SpaRoutingFunction).
const code = /FunctionCode: \|\n((?: {8}.*\n|\n)+)/.exec(template)![1]!.replace(/^ {8}/gm, '');
type Response = { statusCode: number; headers: Record<string, { value: string }>; body: { encoding: string; data: string } };
type Request = { uri: string };
const handler = new Function(`${code}; return handler;`)() as (event: { request: Request }) => Request | Response;
const route = (uri: string) => handler({ request: { uri } });

describe('CloudFront routing (SpaRoutingFunction)', () => {
  it('serves the home page at the bare domain, and each page from its own pre-rendered file', () => {
    expect(route('/')).toEqual({ uri: '/index.html' });
    expect(route('/resume')).toEqual({ uri: '/resume/index.html' });
    expect(route('/analytics/')).toEqual({ uri: '/analytics/index.html' });
  });

  it('passes files through to S3 untouched', () => {
    for (const uri of ['/robots.txt', '/sitemap.xml', '/assets/index-abc.js', '/og-image.png']) expect(route(uri)).toEqual({ uri });
  });

  it('answers any other page address with a real 404 that links back into the site', { tags: ['negative'] }, () => {
    for (const uri of ['/this-page-does-not-exist', '/Contact-us', '/resume/old', '/%3Cscript%3E']) {
      const response = route(uri) as Response;
      expect(response.statusCode, uri).toBe(404);
      expect(response.headers['content-type']!.value).toBe('text/html; charset=utf-8');
      expect(response.body.data).toContain('<h1>Page not found</h1>');
      expect(response.body.data).toContain('<a href="/home">Home</a>');
      expect(response.body.data).toContain('noindex');
      // Nothing from the address is echoed into the page.
      expect(response.body.data).not.toContain(uri);
    }
  });

  it('keeps the function within CloudFront Functions\' 10 KB size limit', () => {
    expect(new TextEncoder().encode(code).length).toBeLessThan(10_240);
  });
});
