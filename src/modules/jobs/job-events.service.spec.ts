import { JobStatus } from '@prisma/client';
import { JobEventsService, parseJobEvent } from './job-events.service';
import type Redis from 'ioredis';

describe('parseJobEvent', () => {
  it('lit un événement valide', () => {
    expect(parseJobEvent(JSON.stringify({ jobId: 'abc', status: 'RUNNING', progress: 40 }))).toEqual({
      jobId: 'abc',
      status: JobStatus.RUNNING,
      progress: 40,
    });
  });

  it('ignore un message illisible, démesuré ou hors forme', () => {
    expect(parseJobEvent('pas du json')).toBeNull();
    expect(parseJobEvent('x'.repeat(8_193))).toBeNull();
    expect(parseJobEvent(JSON.stringify({ jobId: 'abc', status: 'EXPLOSE' }))).toBeNull();
    expect(parseJobEvent(JSON.stringify({ status: 'RUNNING' }))).toBeNull();
    expect(parseJobEvent(JSON.stringify({ jobId: 'x'.repeat(65), status: 'RUNNING' }))).toBeNull();
    expect(parseJobEvent('null')).toBeNull();
  });

  it('borne progression et erreur', () => {
    const event = parseJobEvent(
      JSON.stringify({ jobId: 'abc', status: 'FAILED', progress: 250, error: 'e'.repeat(900) }),
    );
    expect(event?.progress).toBe(100);
    expect(event?.error).toHaveLength(500);
  });
  it('à l’émission : événement borné publié, hors forme jamais publié', async () => {
    const publish = jest.fn().mockResolvedValue(1);
    const service = new JobEventsService({ publish } as unknown as Redis);
    await service.publish({
      jobId: 'abc',
      status: JobStatus.FAILED,
      progress: 250,
      error: 'e'.repeat(900),
    });
    const [, payload] = publish.mock.calls[0] as [string, string];
    const sent = JSON.parse(payload) as { progress: number; error: string };
    expect(sent.progress).toBe(100);
    expect(sent.error).toHaveLength(500);
    publish.mockClear();
    const refused = await service.publish({
      jobId: '',
      status: JobStatus.RUNNING,
    });
    expect(refused).toBe(0);
    expect(publish).not.toHaveBeenCalled();
  });
});
