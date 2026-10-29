import { StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { HandlerResponse } from '../application/handler-response.js';
import { runRawHandler } from './route-script.adapter.js';

const request = { method: 'GET', originalUrl: '/api/v1/raw', headers: {} } as unknown as Request;

function response() {
  return { status: vi.fn(), setHeader: vi.fn() };
}

async function bytesOf(file: StreamableFile): Promise<number[]> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.getStream()) chunks.push(chunk as Buffer);
  return [...Buffer.concat(chunks)];
}

describe('runRawHandler', () => {
  it('streams a byte body with the handler status and headers (not JSON)', async () => {
    const webp = new Uint8Array([82, 73, 70, 70]);
    const res = response();
    const answer = new HandlerResponse(webp, {
      headers: { 'Content-Type': 'image/webp', 'Content-Length': '999', ETag: '"v1"' },
    });

    const handler = () => Promise.resolve(answer);

    const body = await runRawHandler(handler, request, res as unknown as Response, {});

    expect(body).toBeInstanceOf(StreamableFile);
    expect(await bytesOf(body as StreamableFile)).toEqual([82, 73, 70, 70]);
    expect((body as StreamableFile).getHeaders().length).toBe(4);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.setHeader).toHaveBeenCalledWith('content-type', 'image/webp');
    expect(res.setHeader).toHaveBeenCalledWith('etag', '"v1"');
    expect(res.setHeader).not.toHaveBeenCalledWith('content-length', expect.anything());
  });

  it('answers JSON and text bodies as they are', async () => {
    const json = { ok: true };
    const res = response();
    const handler = () => Promise.resolve(HandlerResponse.json(json, { status: 202 }));
    const text = () => Promise.resolve(new HandlerResponse('CON Welcome'));

    expect(await runRawHandler(handler, request, res as unknown as Response, {})).toBe(json);
    expect(res.status).toHaveBeenCalledWith(202);
    expect(await runRawHandler(text, request, response() as unknown as Response, {})).toBe(
      'CON Welcome',
    );
  });

  it('answers no body for a redirect', async () => {
    const res = response();
    const handler = () =>
      Promise.resolve(HandlerResponse.redirect('https://cdn.example/a.png', 302));

    expect(await runRawHandler(handler, request, res as unknown as Response, {})).toBeNull();
    expect(res.status).toHaveBeenCalledWith(302);
    expect(res.setHeader).toHaveBeenCalledWith('location', 'https://cdn.example/a.png');
  });
});
